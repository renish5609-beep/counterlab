"use client";
import { createContext, useContext } from "react";
import type { LabPayload } from "./types";

/**
 * Trusted, server-validated data (source provenance, comment-derived questions) that
 * library components read directly, so the model never writes titles, URLs or timestamps.
 */
export const LabDataContext = createContext<LabPayload | null>(null);
export const useLabData = () => useContext(LabDataContext);
