-- AlterTable
ALTER TABLE "SehItem" ADD COLUMN     "kirimPrice" DECIMAL(14,2),
ADD COLUMN     "kirimSum" DECIMAL(14,2),
ADD COLUMN     "motorHp" INTEGER,
ADD COLUMN     "motorType" VARCHAR(1),
ADD COLUMN     "unitKind" VARCHAR(10) NOT NULL DEFAULT 'QISM';

-- CreateIndex
CREATE INDEX "SehItem_source_kirimAt_idx" ON "SehItem"("source", "kirimAt");
