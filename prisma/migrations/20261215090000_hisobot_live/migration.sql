-- Additive: Hisobot stage 2 (live month, Seh/UCS auto kirim, oy yopish, kassa filter). New columns are nullable / defaulted;
-- no existing table but HisobotMonth / HisobotRow is changed. Months up to 2026-11 are the Excel import: closed.
-- AlterTable
ALTER TABLE "HisobotMonth" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedById" TEXT,
ADD COLUMN     "rateUzs" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "HisobotRow" ADD COLUMN     "movedFrom" VARCHAR(7),
ADD COLUMN     "sehItemId" TEXT,
ADD COLUMN     "source" VARCHAR(5);

-- CreateTable
CREATE TABLE "HisobotIssue" (
    "id" TEXT NOT NULL,
    "sehItemId" TEXT NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "note" VARCHAR(300),
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HisobotIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HisobotKassaLink" (
    "id" TEXT NOT NULL,
    "kassaEntryId" TEXT NOT NULL,
    "monthId" TEXT NOT NULL,
    "include" BOOLEAN,
    "section" VARCHAR(120),
    "text" VARCHAR(300),
    "usdOverride" DECIMAL(18,2),
    "rowId" TEXT,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "snapshot" JSONB,
    "reviewedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HisobotKassaLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HisobotKassaRule" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "include" BOOLEAN NOT NULL,
    "section" VARCHAR(120),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HisobotKassaRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HisobotIssue_sehItemId_key" ON "HisobotIssue"("sehItemId");

-- CreateIndex
CREATE UNIQUE INDEX "HisobotKassaLink_kassaEntryId_key" ON "HisobotKassaLink"("kassaEntryId");

-- CreateIndex
CREATE INDEX "HisobotKassaLink_monthId_idx" ON "HisobotKassaLink"("monthId");

-- CreateIndex
CREATE INDEX "HisobotKassaLink_rowId_idx" ON "HisobotKassaLink"("rowId");

-- CreateIndex
CREATE UNIQUE INDEX "HisobotKassaRule_categoryId_key" ON "HisobotKassaRule"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "HisobotRow_sehItemId_key" ON "HisobotRow"("sehItemId");

-- AddForeignKey
ALTER TABLE "HisobotRow" ADD CONSTRAINT "HisobotRow_sehItemId_fkey" FOREIGN KEY ("sehItemId") REFERENCES "SehItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HisobotIssue" ADD CONSTRAINT "HisobotIssue_sehItemId_fkey" FOREIGN KEY ("sehItemId") REFERENCES "SehItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HisobotKassaLink" ADD CONSTRAINT "HisobotKassaLink_monthId_fkey" FOREIGN KEY ("monthId") REFERENCES "HisobotMonth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HisobotKassaLink" ADD CONSTRAINT "HisobotKassaLink_rowId_fkey" FOREIGN KEY ("rowId") REFERENCES "HisobotRow"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Imported months count as closed (Dekabr 2026 is the first live month).
UPDATE "HisobotMonth" SET "closedAt" = "createdAt" WHERE "ym" <= '2026-11' AND "closedAt" IS NULL;
