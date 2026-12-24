import { prisma } from "../config/prisma";
import { generateAccessToken } from "../utils/jwt";
import { hashPassword, verifyPassword } from "../utils/password";
import { HttpError } from "../utils/errors";
import { uploadPhoto, discardPhoto } from "../utils/cloudinary";
import { RegisterInput } from "../validators/auth.validator";
import { createRefreshToken } from "./refresh-token.service";

const alreadyRegistered = () =>
    new HttpError(409, "Email or phone already registered");

export const registerUser = async (input: RegisterInput) => {

    const { name, email, password, phone, role, detail, photo } = input;

    // Normalize email
    const normalizedEmail = email.trim().toLowerCase();

    // Check existing user
    const existingUser = await prisma.user.findFirst({
        where: {
            OR: [{ email: normalizedEmail }, { phone }]
        },
        select: {
            id: true
        }
    });

    if (existingUser) {
        throw alreadyRegistered();
    }

    // Hash password
    const hashedPassword = await hashPassword(password);

    const uploaded = photo ? await uploadPhoto(photo) : undefined;

    try {
        return await prisma.$transaction(async (tx) => {
            // Create user
            const user = await tx.user.create({
                data: {
                    name: name.trim(),
                    email: normalizedEmail,
                    password: hashedPassword,
                    phone,
                    role,
                    detail: {
                        create: {
                            ...detail,
                            termsAcceptedAt: new Date(),
                            photoUrl: uploaded?.url,
                            photoPublicId: uploaded?.publicId
                        }
                    }
                },
                select: {
                    id: true,
                    name: true,
                    email: true,
                    role: true,
                    createdAt: true
                }
            });

            return {
                user,
                accessToken: generateAccessToken(user),
                refreshToken: await createRefreshToken(user.id, tx)
            };
        });
    } catch (error) {
        if (uploaded) {
            await discardPhoto(uploaded.publicId, uploaded.deleteToken);
        }

        if ((error as { code?: unknown }).code === "P2002") {
            throw alreadyRegistered();
        }

        throw error;
    }
};

export const loginUser = async (
    email: string,
    password: string
) => {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
        where: {
            email: normalizedEmail
        }
    });

    const isPasswordValid = await verifyPassword(user?.password, password);

    if (!user || !isPasswordValid) {
        throw new HttpError(401, "Invalid email or password");
    }

    return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
    };
};
