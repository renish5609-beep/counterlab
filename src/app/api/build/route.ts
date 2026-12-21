import { z } from "zod";
import type { BuildEvent, SourceInfo } from "@/lab/types";
import { composeLab } from "@/server/compose";
import { extractSpec } from "@/server/extract";
import { gatewayConfigured, gatewayErrorMessage } from "@/server/gateway";
import { monidConfigured, runYouTube } from "@/server/monid";
import { allow, sameOrigin } from "@/server/ratelimit";
import { cachedAnalysis, storeAnalysis } from "@/server/analysis-cache";
import { parseYouTubeId, watchUrl } from "@/server/youtube";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const body = z.object({
  url: z.string().max(500),
  claim: z.string().max(280).optional(),
});

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Cross-origin requests are not accepted." }, { status: 403 });
  if (!(req.headers.get("content-type") ?? "").includes("application/json"))
    return Response.json({ error: "Send JSON." }, { status: 415 });
  const raw = await req.text();
  if (raw.length > 4000) return Response.json({ error: "Request too large." }, { status: 413 });
  let input: z.infer<typeof body>;
  try {
    input = body.parse(JSON.parse(raw));
  } catch {
    return Response.json({ error: "Send a YouTube URL (and optionally a claim of at most 280 characters)." }, { status: 400 });
  }
  const videoId = parseYouTubeId(input.url);
  if (!videoId) {
    return Response.json(
      { error: "That isn't a public YouTube video link. Paste a youtube.com/watch, youtu.be or shorts URL." },
      { status: 400 },
    );
  }
  if (!monidConfigured() || !gatewayConfigured()) {
    return Response.json({ error: "Server is missing MONID_API_KEY or THESYS_API_KEY. See README setup." }, { status: 503 });
  }
  const client = req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allow(client)) {
    return Response.json({ error: "Too many experiments from this address. Wait a few minutes and try again." }, { status: 429 });
  }
  const userClaim = input.claim?.replace(/[\u0000-\u001f]/g, " ").trim() || undefined;
  const signal = req.signal;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: BuildEvent | { type: "ui-reset" }) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
        } catch {
          // client went away
        }
      };
      const t0 = Date.now();
      let tStage = t0;
      const lap = (stage: "retrieve" | "identify" | "build") => {
        const now = Date.now();
        send({ type: "timing", stage, ms: now - tStage });
        tStage = now;
      };
      try {
        send({ type: "stage", stage: "retrieve", status: "active", detail: "Asking Monid for the video, captions and comments" });
        // Comments are optional context: once the video and captions are back, wait at most 3 s more.
        const commentsP = runYouTube("comments", videoId);
        const [video, transcript] = await Promise.all([runYouTube("video", videoId), runYouTube("transcript", videoId)]);
        const comments = await Promise.race([
          commentsP,
          new Promise<Awaited<typeof commentsP>>((r) =>
            setTimeout(
              () =>
                r({
                  data: null,
                  trace: {
                    tool: "sft /free/youtube/comments",
                    provider: "sft",
                    endpoint: "/free/youtube/comments",
                    maxCost: 0,
                    status: "unavailable",
                    mode: "live",
                    note: "Comments were still loading, so this build went ahead without them.",
                  },
                }),
              3000,
            ),
          ),
        ]);
        if (!video.data) {
          send({ type: "stage", stage: "retrieve", status: "error" });
          send({
            type: "error",
            message:
              video.trace.httpStatus === 404
                ? "Monid couldn't find that video. It may be private, deleted or unavailable."
                : `Source retrieval failed: ${video.trace.note ?? "Monid returned an error."}`,
            retryable: video.trace.httpStatus !== 404,
          });
          return;
        }
        const v = video.data;
        const source: SourceInfo = {
          videoId,
          url: watchUrl(videoId),
          title: v.title,
          channel: v.channel?.name ?? "Unknown channel",
          durationSeconds: v.durationSeconds ?? undefined,
          postedAt: v.postedAt ?? undefined,
          thumbnailUrl: v.thumbnailUrl && /^https:\/\/i\.ytimg\.com\//.test(v.thumbnailUrl) ? v.thumbnailUrl : null,
          captions: transcript.data ? "retrieved" : "unavailable",
          captionLanguage: transcript.data?.language ?? undefined,
          comments: comments.data?.comments.length ? "retrieved" : "unavailable",
          commentCount: comments.data?.comments.length,
          traces: [video.trace, transcript.trace, comments.trace],
        };
        send({ type: "source", source });
        lap("retrieve");
        send({ type: "stage", stage: "retrieve", status: "done" });

        send({ type: "stage", stage: "identify", status: "active", detail: "Finding a testable claim and its assumptions" });
        if (!transcript.data && !userClaim) {
          send({ type: "stage", stage: "identify", status: "error" });
          send({
            type: "unsupported",
            reason:
              "Monid could not retrieve captions for this video, so there is no transcript to ground a claim in. Type the claim you want to test and try again.",
            source,
          });
          return;
        }
        let result = cachedAnalysis(videoId, userClaim);
        try {
          if (!result) {
            const tA = Date.now();
            result = await extractSpec({ video: v, transcript: transcript.data, comments: comments.data, userClaim }, signal);
            if (result.ok) result.spec.analysis = { mode: "live", at: new Date().toISOString(), ms: Date.now() - tA };
            storeAnalysis(videoId, userClaim, result);
          }
        } catch (e) {
          send({ type: "stage", stage: "identify", status: "error" });
          send({ type: "error", message: `Claim analysis failed: ${gatewayErrorMessage(e)}`, retryable: true });
          return;
        }
        if (!result.ok) {
          send({ type: "stage", stage: "identify", status: "error" });
          send({ type: "unsupported", reason: result.reason, source });
          return;
        }
        send({ type: "spec", spec: result.spec });
        lap("identify");
        send({ type: "stage", stage: "identify", status: "done" });

        send({ type: "stage", stage: "build", status: "active", detail: "OpenUI is composing the experiment" });
        const out = await composeLab(
          result.spec,
          {
            onMeta: (m) => send({ type: "ui-meta", ...m }),
            onDelta: (delta) => send({ type: "ui", delta }),
            onReset: () => send({ type: "ui-reset" }),
          },
          signal,
        );
        if (out.mode === "aborted") return;
        lap("build");
        send({ type: "stage", stage: "build", status: out.mode === "live" ? "done" : "error" });
        // The validated, stripped program. The client treats the lab as complete only after this.
        send({ type: "final", program: out.program, mode: out.mode });
        send({ type: "done", totalMs: Date.now() - t0 });
      } catch (e) {
        console.error("build failed", (e as Error)?.name);
        send({ type: "error", message: "Something went wrong while building this lab. Try again.", retryable: true });
      } finally {
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
