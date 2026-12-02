-- One row per delivered Consulta reply, so one WhatsApp number cannot run the bill.

CREATE TABLE "consulta_replies" (
    "id" TEXT NOT NULL,
    "phone_e164" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consulta_replies_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "consulta_replies_phone_e164_created_at_idx" ON "consulta_replies"("phone_e164", "created_at");
