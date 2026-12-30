CREATE TABLE "Quotation" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "professionalId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Quotation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Quotation_bookingId_status_idx"
ON "Quotation"("bookingId", "status");

CREATE INDEX "Quotation_professionalId_createdAt_idx"
ON "Quotation"("professionalId", "createdAt");

ALTER TABLE "Quotation"
ADD CONSTRAINT "Quotation_bookingId_fkey"
FOREIGN KEY ("bookingId") REFERENCES "Booking"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Quotation"
ADD CONSTRAINT "Quotation_professionalId_fkey"
FOREIGN KEY ("professionalId") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- Only one accepted quotation per booking.
CREATE UNIQUE INDEX "Quotation_one_accepted_per_booking"
ON "Quotation"("bookingId")
WHERE "status" = 'Accepted';
