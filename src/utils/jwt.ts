import jwt from "jsonwebtoken";
import { env } from "../config/env";

const ISSUER = "qazvuwork-api";
const AUDIENCE = "qazvuwork-app";

export const generateAccessToken = (user: {
    id: string;
    role: string;
}) => {
    return jwt.sign(
        {
            userId: user.id,
            role: user.role
        },
        env.jwtSecret,
        {
            algorithm: "HS256",
            expiresIn: "15m",
            issuer: ISSUER,
            audience: AUDIENCE
        }
    );
};

export const verifyAccessToken = (token: string) => {
    return jwt.verify(token, env.jwtSecret, {
        algorithms: ["HS256"],
        issuer: ISSUER,
        audience: AUDIENCE
    });
};
