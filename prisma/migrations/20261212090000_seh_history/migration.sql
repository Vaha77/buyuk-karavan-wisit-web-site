-- Seh history import + UCS parser: additive columns and a widening type change only.
-- AlterTable
ALTER TABLE "SehMessage" ALTER COLUMN "tgMessageId" SET DATA TYPE BIGINT;

-- AlterTable
ALTER TABLE "SehItem" ADD COLUMN     "historical" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isReturn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "counted" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "family" VARCHAR(3),
ADD COLUMN     "modelSize" INTEGER,
ADD COLUMN     "modelVariant" VARCHAR(1),
ADD COLUMN     "party" VARCHAR(12),
ADD COLUMN     "partyNote" VARCHAR(60);
