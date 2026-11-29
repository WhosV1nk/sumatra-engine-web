import { createContext } from "react";

/**
 * Which data drives a twin canvas. "live" reads the live vehicle store;
 * "replay" reads the replay store (pose, time-gated damage). PRD §15.2: the two
 * are explicitly distinguished and never mixed.
 */
export type TwinMode = "live" | "replay";
export const TwinModeContext = createContext<TwinMode>("live");
