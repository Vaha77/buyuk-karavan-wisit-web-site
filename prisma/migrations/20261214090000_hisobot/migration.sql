-- Additive: Hisobot (new tables and enum only). No existing table is changed.
-- CreateEnum
CREATE TYPE "HisobotSide" AS ENUM ('KIRIM', 'CHIQIM');

-- CreateTable
CREATE TABLE "HisobotMonth" (
    "id" TEXT NOT NULL,
    "ym" VARCHAR(7) NOT NULL,
    "sheetName" VARCHAR(60) NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HisobotMonth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HisobotRow" (
    "id" TEXT NOT NULL,
    "monthId" TEXT NOT NULL,
    "side" "HisobotSide" NOT NULL,
    "position" INTEGER NOT NULL,
    "dateText" VARCHAR(40),
    "name" VARCHAR(300) NOT NULL,
    "qty" DECIMAL(18,3),
    "price" DECIMAL(18,4),
    "total" DECIMAL(18,4) NOT NULL,
    "note" VARCHAR(300),
    "isSection" BOOLEAN NOT NULL DEFAULT false,
    "isAstatka" BOOLEAN NOT NULL DEFAULT false,
    "category" VARCHAR(40),
    "createdById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HisobotRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HisobotMonth_ym_key" ON "HisobotMonth"("ym");

-- CreateIndex
CREATE INDEX "HisobotRow_monthId_side_position_idx" ON "HisobotRow"("monthId", "side", "position");

-- AddForeignKey
ALTER TABLE "HisobotRow" ADD CONSTRAINT "HisobotRow_monthId_fkey" FOREIGN KEY ("monthId") REFERENCES "HisobotMonth"("id") ON DELETE CASCADE ON UPDATE CASCADE;

