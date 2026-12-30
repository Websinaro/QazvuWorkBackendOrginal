import { Server, Socket } from "socket.io";
import { randomUUID } from "crypto";
import { prisma } from "./prisma";

type CallUser = {
    userId: string;
    role: string;
};

type ActiveCall = {
    callId: string;
    bookingId: string;
    callerId: string;
    recipientId: string;
    status: "ringing" | "connected";
    timeout?: ReturnType<typeof setTimeout>;
};

const activeCalls = new Map<string, ActiveCall>();
const startingBookings = new Set<string>();


const isValidUser = async (user: CallUser): Promise<boolean> => {
    const account = await prisma.user.findUnique({
        where: { id: user.userId },
        select: { role: true, isSuspended: true }
    });

    return !!account &&
        !account.isSuspended &&
        account.role === user.role;
};

const getCall = (callId: unknown): ActiveCall | undefined => {
    if (typeof callId !== "string") return undefined;
    return activeCalls.get(callId);
};

const isCallBookingValid = async (call: ActiveCall): Promise<boolean> => {
    const booking = await prisma.booking.findUnique({
        where: { id: call.bookingId },
        select: {
            customerId: true,
            professionalId: true,
            status: true
        }
    });

    return !!booking &&
        !!booking.professionalId &&
        ["Accepted", "In Progress"].includes(booking.status) &&
        (
            (booking.customerId === call.callerId &&
                booking.professionalId === call.recipientId) ||
            (booking.customerId === call.recipientId &&
                booking.professionalId === call.callerId)
        );
};

const endCall = (io: Server, call: ActiveCall, reason: string) => {
    if (call.timeout) clearTimeout(call.timeout);

    activeCalls.delete(call.callId);

    const payload = {
        callId: call.callId,
        bookingId: call.bookingId,
        reason
    };

    io.to(`user:${call.callerId}`).emit("call:ended", payload);
    io.to(`user:${call.recipientId}`).emit("call:ended", payload);
};

export const registerCallHandlers = (
    io: Server,
    socket: Socket,
    user: CallUser
) => {
    socket.on("call:start", async (payload: unknown) => {
        try {
            if (
                !payload ||
                typeof payload !== "object" ||
                !("bookingId" in payload) ||
                typeof payload.bookingId !== "string" ||
                !payload.bookingId.trim()
            ) {
                socket.emit("call:error", { message: "Invalid booking ID" });
                return;
            }

            if (!(await isValidUser(user))) {
                socket.emit("call:error", { message: "Account is not authorized" });
                return;
            }

            const booking = await prisma.booking.findUnique({
                where: { id: payload.bookingId },
                select: {
                    customerId: true,
                    professionalId: true,
                    status: true
                }
            });

            if (
                !booking ||
                !booking.professionalId ||
                !["Accepted", "In Progress"].includes(booking.status)
            ) {
                socket.emit("call:error", {
                    message: "This booking is not available for calling"
                });
                return;
            }

            const isCustomer = booking.customerId === user.userId &&
                user.role === "Customer";

            const isProfessional = booking.professionalId === user.userId &&
                user.role === "Professional";

            if (!isCustomer && !isProfessional) {
                socket.emit("call:error", {
                    message: "You cannot call for this booking"
                });
                return;
            }

            if (startingBookings.has(payload.bookingId)) {
                socket.emit("call:error", {
                    message: "A call is already being started for this booking"
                });
                return;
            }

            startingBookings.add(payload.bookingId);

            const existingCall = [...activeCalls.values()].find(
                call => call.bookingId === payload.bookingId
            );

            if (existingCall) {
                startingBookings.delete(payload.bookingId);
                socket.emit("call:error", {
                    message: "A call is already active for this booking"
                });
                return;
            }

            const recipientId = isCustomer
                ? booking.professionalId
                : booking.customerId;

            const call: ActiveCall = {
                callId: randomUUID(),
                bookingId: payload.bookingId,
                callerId: user.userId,
                recipientId,
                status: "ringing"
            };

            call.timeout = setTimeout(() => {
                endCall(io, call, "no_answer");
            }, 30_000);

            activeCalls.set(call.callId, call);
            startingBookings.delete(payload.bookingId);

            io.to(`user:${recipientId}`).emit("call:incoming", {
                callId: call.callId,
                bookingId: call.bookingId,
                callerId: call.callerId
            });

            socket.emit("call:started", {
                callId: call.callId,
                bookingId: call.bookingId
            });
        } catch (error) {
            if (
                payload &&
                typeof payload === "object" &&
                "bookingId" in payload &&
                typeof payload.bookingId === "string"
            ) {
                startingBookings.delete(payload.bookingId);
            }

            console.error("Call start error:", error);
            socket.emit("call:error", { message: "Could not start call" });
        }
    });

    socket.on("call:accept", async (payload: unknown) => {
        try {
            const callId =
                payload && typeof payload === "object" && "callId" in payload
                    ? payload.callId
                    : undefined;

            const call = getCall(callId);

            if (
                !call ||
                call.recipientId !== user.userId ||
                call.status !== "ringing" ||
                !(await isValidUser(user)) ||
                !(await isCallBookingValid(call))
            ) {
                socket.emit("call:error", { message: "Call cannot be accepted" });
                return;
            }

            if (call.timeout) clearTimeout(call.timeout);

            call.timeout = undefined;
            call.status = "connected";

            io.to(`user:${call.callerId}`).emit("call:accepted", {
                callId: call.callId
            });

            socket.emit("call:accepted", { callId: call.callId });
        } catch (error) {
            console.error("Call accept error:", error);
            socket.emit("call:error", { message: "Could not accept call" });
        }
    });

    socket.on("call:reject", async (payload: unknown) => {
        try {
            const callId =
                payload && typeof payload === "object" && "callId" in payload
                    ? payload.callId
                    : undefined;

            const call = getCall(callId);

            if (
                !call ||
                call.recipientId !== user.userId ||
                call.status !== "ringing" ||
                !(await isValidUser(user)) ||
                !(await isCallBookingValid(call)) ||
                activeCalls.get(call.callId) !== call
            ) {
                socket.emit("call:error", { message: "Call cannot be rejected" });
                return;
            }

            endCall(io, call, "rejected");
        } catch (error) {
            console.error("Call reject error:", error);
            socket.emit("call:error", { message: "Could not reject call" });
        }
    });

    socket.on("call:end", async (payload: unknown) => {
        try {
            const callId =
                payload && typeof payload === "object" && "callId" in payload
                    ? payload.callId
                    : undefined;

            const call = getCall(callId);

            if (
                !call ||
                (call.callerId !== user.userId &&
                    call.recipientId !== user.userId) ||
                !(await isValidUser(user)) ||
                !(await isCallBookingValid(call)) ||
                activeCalls.get(call.callId) !== call
            ) {
                socket.emit("call:error", { message: "Call cannot be ended" });
                return;
            }

            endCall(io, call, "ended");
        } catch (error) {
            console.error("Call end error:", error);
            socket.emit("call:error", { message: "Could not end call" });
        }
    });

    socket.on("call:signal", async (payload: unknown) => {
        try {
            if (!payload || typeof payload !== "object") return;

            const data = payload as {
                callId?: unknown;
                signal?: {
                    type?: unknown;
                    data?: unknown;
                };
            };

            const call = getCall(data.callId);

            if (
                !call ||
                call.status !== "connected" ||
                (call.callerId !== user.userId &&
                    call.recipientId !== user.userId) ||
                !(await isValidUser(user)) ||
                !(await isCallBookingValid(call))
            ) {
                socket.emit("call:error", { message: "Invalid call signalling request" });
                return;
            }

            const signal = data.signal;

            if (
                !signal ||
                !["offer", "answer", "candidate"].includes(
                    String(signal.type)
                ) ||
                !signal.data ||
                typeof signal.data !== "object"
            ) {
                socket.emit("call:error", { message: "Invalid signal data" });
                return;
            }

            const serialized = JSON.stringify(signal);

            if (!serialized || Buffer.byteLength(serialized, "utf8") > 16_384) {
                socket.emit("call:error", { message: "Signal data is too large" });
                return;
            }

            const recipientId = call.callerId === user.userId
                ? call.recipientId
                : call.callerId;

            io.to(`user:${recipientId}`).emit("call:signal", {
                callId: call.callId,
                signal
            });
        } catch (error) {
            console.error("Call signalling error:", error);
            socket.emit("call:error", { message: "Could not send call signal" });
        }
    });

    socket.on("disconnect", async () => {
        try {
            const remainingSockets = await io
                .in(`user:${user.userId}`)
                .fetchSockets();

            if (remainingSockets.length > 0) return;

            for (const call of activeCalls.values()) {
                if (
                    call.callerId === user.userId ||
                    call.recipientId === user.userId
                ) {
                    endCall(io, call, "disconnected");
                }
            }
        } catch (error) {
            console.error("Call disconnect cleanup error:", error);
        }
    });
};
