CREATE TABLE "ProfessionalApplication" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "trade" TEXT NOT NULL,
    "experience" INTEGER NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "adminNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfessionalApplication_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProfessionalApplication_userId_key"
ON "ProfessionalApplication"("userId");

CREATE INDEX "ProfessionalApplication_status_createdAt_idx"
ON "ProfessionalApplication"("status", "createdAt");

ALTER TABLE "ProfessionalApplication"
ADD CONSTRAINT "ProfessionalApplication_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
