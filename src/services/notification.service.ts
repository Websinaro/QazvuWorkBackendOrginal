import { prisma } from "../config/prisma";
import { getIO } from "../config/socket";
import { getMessaging } from "../config/firebase";

interface CreateNotificationInput {
    userId: string;
    title: string;
    message: string;
    type: string;
    bookingId?: string;
}

const calculateDistance = (
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number
): number => {
    const toRadians = (degrees: number) =>
        degrees * (Math.PI / 180);

    const earthRadiusKm = 6371;

    const dLat = toRadians(lat2 - lat1);
    const dLon = toRadians(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(dLon / 2) ** 2;

    return earthRadiusKm * 2 * Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a)
    );
};

export const findEligibleProfessionals = async (
    serviceName: string,
    latitude: number,
    longitude: number
) => {
    const professionals = await prisma.user.findMany({
        where: {
            role: "Professional",
            available: true,
            trade: {
                equals: serviceName,
                mode: "insensitive"
            },
            latitude: { not: null },
            longitude: { not: null },
            serviceRadiusKm: { not: null }
        },
        select: {
            id: true,
            latitude: true,
            longitude: true,
            serviceRadiusKm: true
        }
    });

    return professionals.filter((professional) => {
        const distance = calculateDistance(
            latitude,
            longitude,
            professional.latitude!,
            professional.longitude!
        );

        return distance <= professional.serviceRadiusKm!;
    });
};

export const createNotification = async (
    data: CreateNotificationInput
) => {
    // Save notification in database
    const notification = await prisma.notification.create({
        data: {
            userId: data.userId,
            title: data.title,
            message: data.message,
            type: data.type,
            bookingId: data.bookingId
        }
    });

    // Send real-time Socket.IO notification
    const io = getIO();

    io?.to(`user:${data.userId}`).emit(
        "notification:new",
        notification
    );

    // Send Firebase push notification
    try {
        const firebaseMessaging = getMessaging();
        if (!firebaseMessaging) return notification;

        const devices = await prisma.deviceToken.findMany({
            where: { userId: data.userId },
            select: { id: true, token: true }
        });

        for (let i = 0; i < devices.length; i += 500) {
            const batch = devices.slice(i, i + 500);

            const result = await firebaseMessaging.sendEachForMulticast({
                tokens: batch.map(device => device.token),
                notification: {
                    title: data.title,
                    body: data.message
                },
                data: {
                    type: data.type,
                    bookingId: data.bookingId ?? ""
                },
                android: {
                    priority: "high"
                }
            });

            const invalidTokens = batch
                .filter((_, index) => {
                    const code = result.responses[index].error?.code;

                    return (
                        code === "messaging/registration-token-not-registered" ||
                        code === "messaging/invalid-registration-token"
                    );
                })
                .map(device => device.id);

            if (invalidTokens.length > 0) {
                await prisma.deviceToken.deleteMany({
                    where: {
                        id: { in: invalidTokens }
                    }
                });
            }

            console.log(
                `FCM: ${result.successCount} sent, ${result.failureCount} failed`
            );
        }
    } catch (error) {
        console.error("Firebase notification error:", error);
    }

    return notification;
};

export const getUserNotifications = async (
    userId: string
) => {
    return prisma.notification.findMany({
        where: { userId },
        orderBy: {
            createdAt: "desc"
        }
    });
};

export const markNotificationAsRead = async (
    notificationId: string,
    userId: string
) => {
    return prisma.notification.updateMany({
        where: {
            id: notificationId,
            userId
        },
        data: {
            isRead: true
        }
    });
};

export const getUnreadNotificationCount = async (
    userId: string
) => {
    return prisma.notification.count({
        where: {
            userId,
            isRead: false
        }
    });
};
