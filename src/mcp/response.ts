export interface ToolEnvelope<TData> {
  ok: boolean;
  tool: string;
  version: string;
  data: TData | null;
  error: {
    code: string;
    message: string;
  } | null;
}

const RESPONSE_VERSION = "2026-03-28";

export function okEnvelope<TData>(tool: string, data: TData): ToolEnvelope<TData> {
  return {
    ok: true,
    tool,
    version: RESPONSE_VERSION,
    data,
    error: null
  };
}

export function errorEnvelope(tool: string, code: string, message: string): ToolEnvelope<null> {
  return {
    ok: false,
    tool,
    version: RESPONSE_VERSION,
    data: null,
    error: {
      code,
      message
    }
  };
}

