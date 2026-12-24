import "dotenv/config";

const required = (name: string): string => {
    const value = process.env[name];

    if (!value) {
        throw new Error(`${name} is not configured`);
    }

    return value;
};

const jwtSecret = required("JWT_SECRET");

if (Buffer.byteLength(jwtSecret) < 32) {
    throw new Error("JWT_SECRET must be at least 32 bytes long");
}

const isProduction = process.env.NODE_ENV === "production";

const trustProxy = Number(process.env.TRUST_PROXY ?? (isProduction ? 1 : 0));

if (!Number.isInteger(trustProxy) || trustProxy < 0) {
    throw new Error("TRUST_PROXY must be a non-negative integer");
}

export const env = {
    databaseUrl: required("DATABASE_URL"),
    jwtSecret,
    trustProxy,
    cloudinaryCloudName: required("CLOUDINARY_CLOUD_NAME"),
    cloudinaryUploadPreset: required("CLOUDINARY_UPLOAD_PRESET"),
    port: Number(process.env.PORT) || 3000,
    corsOrigins: (process.env.CORS_ORIGINS ?? "")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean)
};
