-- AlterTable
ALTER TABLE "SiteSettings" ADD COLUMN     "sehOwnerChatId" VARCHAR(32),
ADD COLUMN     "sehLinkCode" VARCHAR(40);

-- AlterTable
ALTER TABLE "SehMessage" ADD COLUMN     "prevText" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3);
