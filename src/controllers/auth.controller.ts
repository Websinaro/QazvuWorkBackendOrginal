import { Request, Response } from "express";
import { registerUser ,loginUser} from "../services/auth.service";
import { generateAccessToken } from "../utils/jwt";
import {
    createRefreshToken,
    rotateRefreshToken,
    revokeRefreshToken
} from "../services/refresh-token.service";
import {
    parseSignup,
    parseLogin,
    parseRefreshToken
} from "../validators/auth.validator";
import { TERMS_TEXT, TERMS_VERSION } from "../config/terms";

export const register = async (
    req: Request,
    res: Response
) => {
    // Basic input validation
    const input = parseSignup(req.body, res.locals.photo);

    const result = await registerUser(input);

    return res.status(201).json({
        success: true,
        message: "Registration successful",
        ...result
    });
};


export const login = async (req: Request, res: Response) => {
    const { email, password } = parseLogin(req.body);

    const user = await loginUser(email, password);

    const accessToken = generateAccessToken(user);
    const refreshToken = await createRefreshToken(user.id);

    return res.status(200).json({
        success: true,
        message: "Login successful",
        accessToken,
        refreshToken,
        user
    });
};

export const getMe = (
    req: Request,
    res: Response
) => {
    return res.status(200).json({
        success: true,
        user: req.user
    });
};

export const refresh = async (
    req: Request,
    res: Response
) => {
    const tokens = await rotateRefreshToken(parseRefreshToken(req.body));

    return res.status(200).json({
        success: true,
        message: "Token refreshed successfully",
        ...tokens
    });
};

export const logout = async (
    req: Request,
    res: Response
) => {
    await revokeRefreshToken(parseRefreshToken(req.body));

    return res.status(200).json({
        success: true,
        message: "Logged out successfully"
    });
};

export const getTerms = (
    req: Request,
    res: Response
) => {
    const { role } = req.query;

    if (role !== "customer" && role !== "professional") {
        return res.status(400).json({
            success: false,
            message: "Role must be customer or professional"
        });
    }

    return res.status(200).json({
        success: true,
        version: TERMS_VERSION,
        text: TERMS_TEXT[role]
    });
};
