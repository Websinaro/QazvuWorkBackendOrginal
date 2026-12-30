import { Server } from "socket.io";
import { Server as HttpServer } from "http";
import jwt from "jsonwebtoken";
import { prisma } from "./prisma";
import { registerCallHandlers } from "./call-signaling";

let io: Server | null = null;

export const initializeSocket = (httpServer: HttpServer) => {
    const JWT_SECRET = process.env.JWT_SECRET;

    if (!JWT_SECRET) {
        throw new Error("JWT_SECRET is not configured");
    }

    io = new Server(httpServer, {
        cors: {
            origin: (process.env.CORS_ORIGINS || "").split(",").filter(Boolean),
            methods: ["GET", "POST"]
        }
    });

    io.use((socket, next) => {
        try {
            const token = socket.handshake.auth?.token;

            if (!token || typeof token !== "string") {
                return next(new Error("Authentication required"));
            }

            const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });

            if (
                typeof decoded !== "object" ||
                !decoded ||
                typeof decoded.userId !== "string" ||
                typeof decoded.role !== "string"
            ) {
                return next(new Error("Invalid authentication token"));
            }

            socket.data.user = {
                userId: decoded.userId,
                role: decoded.role
            };

            next();
        } catch {
            next(new Error("Invalid or expired token"));
        }
    });

    io.on("connection", (socket) => {
        const user = socket.data.user;
        const userId = user.userId;

        socket.join(`user:${userId}`);

        console.log(`Socket connected: ${userId}`);

        registerCallHandlers(io!, socket, user);

        socket.on("chat:join", async (bookingId: string) => {
            try {
                if (typeof bookingId !== "string" || !bookingId.trim()) {
                    socket.emit("chat:error", { message: "Invalid booking ID" });
                    return;
                }

                const account = await prisma.user.findUnique({
                    where: { id: userId },
                    select: { role: true, isSuspended: true }
                });

                if (!account || account.isSuspended || account.role !== user.role) {
                    socket.emit("chat:error", { message: "Account is not authorized" });
                    return;
                }

                const booking = await prisma.booking.findUnique({
                    where: { id: bookingId },
                    select: { customerId: true, professionalId: true }
                });

                const isCustomer =
                    user.role === "Customer" && booking?.customerId === userId;
                const isProfessional =
                    user.role === "Professional" && booking?.professionalId === userId;

                if (!booking || (!isCustomer && !isProfessional)) {
                    socket.emit("chat:error", { message: "You cannot access this chat" });
                    return;
                }

                await socket.join(`booking:${bookingId}`);
                socket.emit("chat:joined", { bookingId });
            } catch (error) {
                console.error("Socket chat join error:", error);
                socket.emit("chat:error", { message: "Could not join chat" });
            }
        });

        socket.on("chat:leave", (bookingId: string) => {
            if (typeof bookingId === "string") {
                socket.leave(`booking:${bookingId}`);
            }
        });

        socket.on("disconnect", () => {
            console.log(`Socket disconnected: ${userId}`);
        });
    });

    return io;
};

export const getIO = () => io;
