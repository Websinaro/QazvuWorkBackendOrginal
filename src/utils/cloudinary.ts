import { env } from "../config/env";
import { Photo } from "../validators/auth.validator";
import { HttpError, describeError } from "./errors";

const TIMEOUT = 20 * 1000;

const endpoint = (path: string) =>
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudinaryCloudName)}/${path}`;

const uploadFailed = () =>
    new HttpError(503, "Couldn't upload your photo. Please try again.");

export const uploadPhoto = async (photo: Photo) => {
    const form = new FormData();

    form.set("file", new Blob([photo.data], { type: photo.contentType }), "photo");
    form.set("upload_preset", env.cloudinaryUploadPreset);

    const response = await fetch(endpoint("image/upload"), {
        method: "POST",
        body: form,
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT)
    }).catch((error) => {
        console.error(`Cloudinary upload failed: ${describeError(error)}`);
        throw uploadFailed();
    });

    const result = (await response.json().catch(() => null)) as {
        secure_url?: unknown;
        public_id?: unknown;
        delete_token?: unknown;
        error?: { message?: unknown };
    } | null;

    if (
        !response.ok ||
        typeof result?.secure_url !== "string" ||
        typeof result.public_id !== "string"
    ) {
        console.error(`Cloudinary upload rejected: ${response.status} ${String(result?.error?.message ?? "")}`);
        throw uploadFailed();
    }

    return {
        url: result.secure_url,
        publicId: result.public_id,
        deleteToken: typeof result.delete_token === "string" ? result.delete_token : undefined
    };
};

export const discardPhoto = async (publicId: string, deleteToken?: string) => {
    if (deleteToken) {
        const form = new FormData();

        form.set("token", deleteToken);

        const response = await fetch(endpoint("delete_by_token"), {
            method: "POST",
            body: form,
            redirect: "error",
            signal: AbortSignal.timeout(TIMEOUT)
        }).catch(() => null);

        if (response?.ok) {
            return;
        }
    }

    console.error(`Unused Cloudinary image left behind: ${publicId}`);
};
