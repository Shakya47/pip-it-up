"use client";

import { createContext } from 'react';
import type { PipInstance, PipState, ActivePipTransport } from '@pip-it-up/core';

export interface PipContextValue {
  instance: PipInstance;
  state: PipState;
  isInsidePip: boolean;
  transport?: ActivePipTransport;
}

export const PipContext = createContext<PipContextValue | null>(null);
