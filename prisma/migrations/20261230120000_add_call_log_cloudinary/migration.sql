ALTER TABLE "WorkPhoto" ALTER COLUMN "data" DROP NOT NULL;
ALTER TABLE "WorkPhoto" ADD COLUMN "url" TEXT, ADD COLUMN "publicId" TEXT;

CREATE TABLE "CallLog" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "callerId" TEXT NOT NULL,
    "calleeId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "seconds" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CallLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CallLog_callerId_startedAt_idx" ON "CallLog"("callerId", "startedAt");
CREATE INDEX "CallLog_calleeId_startedAt_idx" ON "CallLog"("calleeId", "startedAt");
