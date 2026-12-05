export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export function toResponse(error: unknown) {
  if (error instanceof HttpError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  if (error instanceof Error && error.name === "ZodError") {
    return Response.json({ error: "Please check the information you entered.", code: "invalid_input" }, { status: 400 });
  }
  console.error(error);
  return Response.json({ error: "Something went wrong." }, { status: 500 });
}
