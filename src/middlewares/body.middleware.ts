import express, { Request, Response, NextFunction } from "express";
import { HttpError } from "../utils/errors";
import { Photo } from "../validators/auth.validator";

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_FIELDS = 25;

export const jsonBody = express.json({ limit: "16kb" });

export const multipartBody = express.raw({
    type: "multipart/form-data",
    limit: MAX_PHOTO_BYTES + 64 * 1024
});

const imageType = (data: Buffer): string | null => {
    if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
        return "image/jpeg";
    }

    if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
        return "image/png";
    }

    if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") {
        return "image/webp";
    }

    return null;
};

export const parseMultipart = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    if (!req.is("multipart/form-data")) {
        return next();
    }

    const form = await new globalThis.Response(new Uint8Array(req.body), {
        headers: { "content-type": req.headers["content-type"]! }
    })
        .formData()
        .catch(() => {
            throw new HttpError(400, "Invalid form data");
        });

    const fields = new Map<string, string>();
    const files: File[] = [];
    let count = 0;

    form.forEach((value, name) => {
        count += 1;

        if (typeof value === "string") {
            fields.set(name, value);
        } else if (name === "photo") {
            files.push(value);
        } else {
            throw new HttpError(400, "Unexpected file");
        }
    });

    if (count > MAX_FIELDS || count !== fields.size + files.length || files.length > 1) {
        throw new HttpError(400, "Invalid form data");
    }

    if (files[0]) {
        const data = Buffer.from(await files[0].arrayBuffer());
        const contentType = imageType(data);

        if (data.length > MAX_PHOTO_BYTES) {
            throw new HttpError(400, "Photo must be 5 MB or smaller");
        }

        if (!contentType) {
            throw new HttpError(400, "Photo must be a JPEG, PNG or WebP image");
        }

        const photo: Photo = { contentType, data: new Uint8Array(data) };

        res.locals.photo = photo;
    }

    req.body = Object.fromEntries(fields);

    next();
};
