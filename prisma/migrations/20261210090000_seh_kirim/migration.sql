-- CreateEnum
CREATE TYPE "SehSource" AS ENUM ('SEH', 'UCS');

-- CreateEnum
CREATE TYPE "SehParseStatus" AS ENUM ('OK', 'CHECK', 'SKIP');

-- CreateEnum
CREATE TYPE "SehDirection" AS ENUM ('OUT', 'IN');

-- AlterTable
ALTER TABLE "SiteSettings" ADD COLUMN     "sehChatId" VARCHAR(32),
ADD COLUMN     "ucsChatId" VARCHAR(32);

-- CreateTable
CREATE TABLE "SehMessage" (
    "id" TEXT NOT NULL,
    "source" "SehSource" NOT NULL,
    "chatId" VARCHAR(32) NOT NULL,
    "tgMessageId" INTEGER NOT NULL,
    "author" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "text" TEXT NOT NULL,
    "editedAt" TIMESTAMP(3),
    "parseStatus" "SehParseStatus" NOT NULL,
    "void" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SehMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SehItem" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "source" "SehSource" NOT NULL,
    "docDate" TIMESTAMP(3) NOT NULL,
    "name" TEXT NOT NULL,
    "normName" TEXT NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit" VARCHAR(8) NOT NULL,
    "direction" "SehDirection" NOT NULL,
    "person" TEXT,
    "kirimAt" TIMESTAMP(3),
    "kirimById" TEXT,

    CONSTRAINT "SehItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SehMessage_chatId_tgMessageId_key" ON "SehMessage"("chatId", "tgMessageId");

-- CreateIndex
CREATE INDEX "SehItem_source_docDate_idx" ON "SehItem"("source", "docDate");

-- CreateIndex
CREATE INDEX "SehItem_messageId_idx" ON "SehItem"("messageId");

-- AddForeignKey
ALTER TABLE "SehItem" ADD CONSTRAINT "SehItem_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "SehMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SehItem" ADD CONSTRAINT "SehItem_kirimById_fkey" FOREIGN KEY ("kirimById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

