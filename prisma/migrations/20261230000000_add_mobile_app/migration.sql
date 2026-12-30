ALTER TABLE "ChatMessage" ADD COLUMN "clientId" TEXT;
CREATE UNIQUE INDEX "ChatMessage_bookingId_senderId_clientId_key" ON "ChatMessage"("bookingId", "senderId", "clientId");

CREATE TABLE "AppJob" (
    "bookingId" TEXT NOT NULL,
    "stage" TEXT,
    "emergency" BOOLEAN NOT NULL DEFAULT false,
    "landmark" TEXT,
    "trackingEnabled" BOOLEAN NOT NULL DEFAULT false,
    "cancelledBy" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "onTheWayAt" TIMESTAMP(3),
    "arrivedAt" TIMESTAMP(3),
    "nextVisitAt" TIMESTAMP(3),
    "visitNote" TEXT,
    "fromLat" DOUBLE PRECISION,
    "fromLng" DOUBLE PRECISION,
    "otp" TEXT,
    "otpTries" INTEGER NOT NULL DEFAULT 0,
    "otpLockedUntil" TIMESTAMP(3),
    "bill" JSONB,
    "paymentStatus" TEXT,
    "paidAt" TIMESTAMP(3),
    CONSTRAINT "AppJob_pkey" PRIMARY KEY ("bookingId")
);

CREATE TABLE "WorkerProfile" (
    "userId" TEXT NOT NULL,
    "about" TEXT NOT NULL DEFAULT '',
    "visitPrice" INTEGER,
    "languages" JSONB NOT NULL DEFAULT '[]',
    "experience" JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT "WorkerProfile_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "WorkPhoto" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkPhoto_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PayoutAccount" (
    "userId" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "last4" TEXT NOT NULL,
    CONSTRAINT "PayoutAccount_pkey" PRIMARY KEY ("userId")
);

CREATE UNIQUE INDEX "PayoutAccount_vendorId_key" ON "PayoutAccount"("vendorId");

CREATE TABLE "PaymentLink" (
    "bookingId" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "commission" DECIMAL(10,2) NOT NULL,
    "workerAmount" DECIMAL(10,2) NOT NULL,
    "status" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PaymentLink_pkey" PRIMARY KEY ("bookingId")
);

CREATE UNIQUE INDEX "PaymentLink_linkId_key" ON "PaymentLink"("linkId");

CREATE INDEX "WorkPhoto_userId_kind_idx" ON "WorkPhoto"("userId", "kind");
