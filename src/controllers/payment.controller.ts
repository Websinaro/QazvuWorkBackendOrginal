import { Request, Response } from "express";
import { createHash } from "crypto";
import { prisma } from "../config/prisma";
import { getCashfreeClient } from "../config/cashfree";

const isCashfreeConfigurationError = (error: unknown): boolean => {
    return (
        error instanceof Error &&
        error.message === "Cashfree credentials are not configured"
    );
};

const respondToPaymentConfigurationError = (
    error: unknown,
    res: Response
): boolean => {
    if (!isCashfreeConfigurationError(error)) {
        return false;
    }

    res.status(503).json({
        success: false,
        message: "Payment service is not configured yet"
    });

    return true;
};


// POST /api/payments/create-order
export const createPaymentOrder = async (
    req: Request,
    res: Response
) => {
    try {
        const { bookingId } = req.body;
        const customerId = req.user!.userId;

        if (
            typeof bookingId !== "string" ||
            !bookingId.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid booking ID is required"
            });
        }

        const quotation = await prisma.quotation.findFirst({
            where: {
                bookingId,
                status: "Accepted",
                booking: {
                    customerId
                }
            },
            include: {
                booking: {
                    select: {
                        id: true,
                        customerId: true,
                        status: true
                    }
                }
            }
        });

        if (!quotation) {
            return res.status(404).json({
                success: false,
                message: "Accepted quotation not found"
            });
        }

        if (quotation.booking.status !== "Accepted") {
            return res.status(409).json({
                success: false,
                message: "Booking is not ready for payment"
            });
        }

        const amount = Number(quotation.amount);

        if (
            !Number.isFinite(amount) ||
            amount <= 0 ||
            Math.round(amount * 100) !== amount * 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid quotation amount"
            });
        }

        const customer = await prisma.user.findUnique({
            where: { id: customerId },
            select: {
                id: true,
                name: true,
                email: true,
                phone: true
            }
        });

        if (!customer || !customer.phone) {
            return res.status(400).json({
                success: false,
                message: "A valid customer phone number is required"
            });
        }

        const cashfree = getCashfreeClient();

        const idempotencyKey =
            `cashfree:${bookingId}:${quotation.id}`;

        let payment = await prisma.payment.findUnique({
            where: { idempotencyKey }
        });

        if (payment && payment.status !== "Pending") {
            return res.status(409).json({
                success: false,
                message: "This quotation already has a processed payment"
            });
        }

        if (payment?.providerOrderId) {
            const existingOrder = await cashfree.PGFetchOrder(
                payment.providerOrderId
            );

            const sessionId =
                existingOrder.data.payment_session_id;

            if (!sessionId) {
                return res.status(502).json({
                    success: false,
                    message: "Cashfree payment session is unavailable"
                });
            }

            return res.status(200).json({
                success: true,
                message: "Existing payment order retrieved",
                orderId: payment.providerOrderId,
                paymentSessionId: sessionId,
                amount,
                currency: "INR",
                paymentId: payment.id
            });
        }

        if (!payment) {
            payment = await prisma.payment.create({
                data: {
                    bookingId,
                    customerId,
                    amount: quotation.amount,
                    currency: "INR",
                    provider: "Cashfree",
                    idempotencyKey,
                    status: "Pending"
                }
            });
        }

        const orderId =
            `QW_${payment.id.replace(/-/g, "")}`;

        try {
            const order = await cashfree.PGCreateOrder(
                {
                    order_id: orderId,
                    order_amount: amount,
                    order_currency: "INR",
                    customer_details: {
                        customer_id: customer.id.replace(/-/g, ""),
                        customer_name: customer.name,
                        customer_email: customer.email,
                        customer_phone: customer.phone
                    },
                    order_note: `QazvuWork booking ${bookingId}`
                },
                undefined,
                payment.id
            );

            const createdOrder = order.data;

            if (
                !createdOrder.order_id ||
                !createdOrder.payment_session_id
            ) {
                throw new Error(
                    "Cashfree returned incomplete order details"
                );
            }

            await prisma.payment.update({
                where: { id: payment.id },
                data: {
                    providerOrderId: createdOrder.order_id
                }
            });

            return res.status(201).json({
                success: true,
                message: "Cashfree payment order created successfully",
                orderId: createdOrder.order_id,
                paymentSessionId: createdOrder.payment_session_id,
                amount: createdOrder.order_amount,
                currency: createdOrder.order_currency,
                paymentId: payment.id
            });

        } catch (gatewayError) {
            console.error(
                "Cashfree order creation error:",
                gatewayError
            );

            return res.status(502).json({
                success: false,
                message: "Unable to create Cashfree payment order. Please retry."
            });
        }

    } catch (error) {
        if (respondToPaymentConfigurationError(error, res)) return;
        console.error("Create payment order error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to create payment order"
        });
    }
};

// POST /api/payments/verify
export const verifyPayment = async (
    req: Request,
    res: Response
) => {
    try {
        const { orderId } = req.body;

        if (
            typeof orderId !== "string" ||
            !orderId.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid Cashfree order ID is required"
            });
        }

        const payment = await prisma.payment.findFirst({
            where: {
                providerOrderId: orderId,
                customerId: req.user!.userId,
                provider: "Cashfree",
                status: {
                    in: ["Pending", "Captured"]
                }
            }
        });

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Payment not found"
            });
        }

        if (payment.status === "Captured") {
            return res.status(200).json({
                success: true,
                message: "Payment already verified",
                status: "Captured"
            });
        }

        const cashfree = getCashfreeClient();

        const [orderResponse, paymentsResponse] =
            await Promise.all([
                cashfree.PGFetchOrder(orderId),
                cashfree.PGOrderFetchPayments(orderId)
            ]);

        const order = orderResponse.data;

        if (
            order.order_id !== orderId ||
            order.order_status !== "PAID" ||
            Number(order.order_amount) !== Number(payment.amount) ||
            order.order_currency !== payment.currency
        ) {
            return res.status(409).json({
                success: false,
                message: "Payment has not been completed or order details do not match",
                status: "Pending"
            });
        }

        const successfulPayment =
            paymentsResponse.data.find((item) =>
                item.payment_status === "SUCCESS" &&
                item.order_id === orderId &&
                item.is_captured !== false &&
                Number(item.payment_amount) === Number(payment.amount) &&
                item.payment_currency === payment.currency
            );

        if (!successfulPayment?.cf_payment_id) {
            return res.status(409).json({
                success: false,
                message: "Successful captured payment not found"
            });
        }

        const updated = await prisma.payment.updateMany({
            where: {
                id: payment.id,
                status: "Pending",
                providerOrderId: orderId
            },
            data: {
                providerPaymentId:
                    successfulPayment.cf_payment_id,
                status: "Captured",
                capturedAt: new Date(),
                paymentMethod:
                    successfulPayment.payment_group || null
            }
        });

        if (updated.count !== 1) {
            const latest = await prisma.payment.findUnique({
                where: { id: payment.id }
            });

            if (latest?.status === "Captured") {
                return res.status(200).json({
                    success: true,
                    message: "Payment already verified",
                    status: "Captured"
                });
            }

            return res.status(409).json({
                success: false,
                message: "Payment processing conflict"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Payment verified successfully",
            status: "Captured"
        });

    } catch (error) {
        if (respondToPaymentConfigurationError(error, res)) return;
        console.error("Cashfree payment verification error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to verify payment"
        });
    }
};

// POST /api/payments/webhook
export const handleCashfreeWebhook = async (
    req: Request,
    res: Response
) => {
    try {
        if (!Buffer.isBuffer(req.body)) {
            return res.status(400).json({
                success: false,
                message: "Invalid webhook body"
            });
        }

        const signature =
            req.headers["x-webhook-signature"];

        const timestamp =
            req.headers["x-webhook-timestamp"];

        if (
            typeof signature !== "string" ||
            typeof timestamp !== "string"
        ) {
            return res.status(400).json({
                success: false,
                message: "Missing Cashfree webhook headers"
            });
        }

        const rawBody = req.body.toString("utf8");

        let event;

        try {
            event = getCashfreeClient().PGVerifyWebhookSignature(
                signature,
                rawBody,
                timestamp
            );
        } catch {
            return res.status(400).json({
                success: false,
                message: "Invalid Cashfree webhook signature"
            });
        }

        const eventType = event.type;
        const data = event.object?.data;
        const orderData = data?.order;
        const paymentData = data?.payment;

        const supportedEvents = [
            "PAYMENT_SUCCESS_WEBHOOK",
            "PAYMENT_FAILED_WEBHOOK"
        ];

        if (!supportedEvents.includes(eventType)) {
            return res.status(200).json({
                success: true,
                message: "Event ignored"
            });
        }

        const orderId = orderData?.order_id;
        const paymentId = paymentData?.cf_payment_id;

        if (
            typeof orderId !== "string" ||
            typeof paymentId !== "string" ||
            paymentData?.order_id !== orderId
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid Cashfree payment event"
            });
        }

        const payment = await prisma.payment.findFirst({
            where: {
                providerOrderId: orderId,
                provider: "Cashfree"
            }
        });

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Matching payment record not found"
            });
        }

        const eventId = createHash("sha256")
            .update(rawBody)
            .digest("hex");

        if (eventType === "PAYMENT_SUCCESS_WEBHOOK") {
            if (
                paymentData.payment_status !== "SUCCESS" ||
                paymentData.is_captured === false ||
                Number(paymentData.payment_amount) !==
                    Number(payment.amount) ||
                paymentData.payment_currency !== payment.currency
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Webhook payment details do not match"
                });
            }
        }

        await prisma.$transaction(async (tx) => {
            await tx.paymentWebhookEvent.create({
                data: {
                    eventId,
                    eventType
                }
            });

            if (eventType === "PAYMENT_SUCCESS_WEBHOOK") {
                const updated = await tx.payment.updateMany({
                    where: {
                        id: payment.id,
                        status: { in: ["Pending", "Failed"] },
                        providerOrderId: orderId,
                        OR: [
                            { providerPaymentId: null },
                            { providerPaymentId: paymentId }
                        ]
                    },
                    data: {
                        providerPaymentId: paymentId,
                        status: "Captured",
                        capturedAt: new Date(),
                        failureReason: null,
                        paymentMethod:
                            paymentData.payment_group || null
                    }
                });

                if (updated.count !== 1) {
                    const latest = await tx.payment.findUnique({
                        where: { id: payment.id }
                    });

                    if (
                        latest?.status !== "Captured" ||
                        latest.providerPaymentId !== paymentId
                    ) {
                        throw new Error(
                            "Payment success webhook state conflict"
                        );
                    }
                }
            }

            if (eventType === "PAYMENT_FAILED_WEBHOOK") {
                const updated = await tx.payment.updateMany({
                    where: {
                        id: payment.id,
                        status: "Pending",
                        providerOrderId: orderId
                    },
                    data: {
                        status: "Failed",
                        failureReason: "Cashfree payment failed"
                    }
                });

                if (updated.count !== 1) {
                    const latest = await tx.payment.findUnique({
                        where: { id: payment.id }
                    });

                    if (
                        latest?.status !== "Captured" &&
                        latest?.status !== "Failed"
                    ) {
                        throw new Error(
                            "Payment failure webhook state conflict"
                        );
                    }
                }
            }

            await tx.paymentWebhookEvent.update({
                where: { eventId },
                data: { processed: true }
            });
        });

        return res.status(200).json({
            success: true,
            message: "Cashfree webhook processed successfully"
        });

    } catch (error) {
        if (respondToPaymentConfigurationError(error, res)) return;

        if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "P2002"
        ) {
            return res.status(200).json({
                success: true,
                message: "Duplicate webhook ignored"
            });
        }

        console.error("Cashfree webhook processing error:", error);

        return res.status(500).json({
            success: false,
            message: "Cashfree webhook processing failed"
        });
    }
};
