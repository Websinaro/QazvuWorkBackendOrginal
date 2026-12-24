export class HttpError extends Error {
    constructor(
        readonly status: number,
        message: string
    ) {
        super(message);
    }
}

export const describeError = (error: unknown): string => {
    if (!(error instanceof Error)) {
        return "Unknown error";
    }

    const code = (error as { code?: unknown }).code;
    const frames = (error.stack ?? "")
        .split("\n")
        .filter((line) => line.startsWith("    at "))
        .join("\n");

    return `${error.name}${typeof code === "string" ? ` [${code}]` : ""}\n${frames}`;
};
