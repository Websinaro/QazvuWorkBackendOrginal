import { Request, Response } from "express";
import { registerUser ,loginUser} from "../services/auth.service";
import { generateAccessToken } from "../utils/jwt";
import { createRefreshToken, rotateRefreshToken } from "../services/refresh-token.service";

export const register = async (
    req: Request,
    res: Response
) => {
    try {
        const { name, email, password } = req.body;

        // Basic input validation
        if (!name || !email || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, email and password are required"
            });
        }

        if (
            typeof name !== "string" ||
            typeof email !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid input types"
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: "Password must contain at least 8 characters"
            });
        }

        const user = await registerUser({
            name,
            email,
            password
        });

        return res.status(201).json({
            success: true,
            message: "Registration successful",
            user
        });

    } catch (error) {
        if (
            error instanceof Error &&
            error.message === "EMAIL_ALREADY_REGISTERED"
        ) {
            return res.status(409).json({
                success: false,
                message: "Email already registered"
            });
        }

        console.error("Registration error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
};


export const login = async (req: Request, res: Response) => {
    try {
        const { email, password } = req.body;

        if (
            typeof email !== "string" ||
            typeof password !== "string" ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        if (email.length > 254 || password.length > 128) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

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

    } catch (error) {

        if (
            error instanceof Error &&
            error.message === "INVALID_CREDENTIALS"
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        console.error("Login error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
    }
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
    try {
        const { refreshToken } = req.body;

        if (
            typeof refreshToken !== "string" ||
            !refreshToken.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Refresh token is required"
            });
        }

        const tokens = await rotateRefreshToken(refreshToken);

        return res.status(200).json({
            success: true,
            message: "Token refreshed successfully",
            ...tokens
        });

      } catch (error) {
         if (error instanceof Error && error.message === "ACCOUNT_SUSPENDED") {
             return res.status(403).json({
                 success: false,
                 message: "Your account has been suspended"
             });
         }

         if (error instanceof Error && error.message === "INVALID_REFRESH_TOKEN") {
             return res.status(401).json({
                 success: false,
                 message: "Invalid or expired refresh token"
             });
         }

         console.error("REFRESH ERROR:", error);
         console.error("ERROR MESSAGE:", (error as Error).message);
         console.error("ERROR STACK:", (error as Error).stack);

         return res.status(500).json({
            success: false,
            message: "Internal server error"
        });
      }
    };
      
