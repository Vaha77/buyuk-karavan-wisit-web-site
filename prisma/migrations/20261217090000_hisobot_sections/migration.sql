-- Additive: Sozlamalar → Bo'limlar (the user's own section list per side).
CREATE TABLE "HisobotSection" (
    "id" TEXT NOT NULL,
    "side" "HisobotSide" NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HisobotSection_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "HisobotSection_side_name_key" ON "HisobotSection"("side", "name");
