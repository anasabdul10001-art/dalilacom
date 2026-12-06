-- The admin can read and correct the translations the AI made: keep the original text and mark the ones a person fixed.
ALTER TABLE "ContentTranslation" ADD COLUMN "source" TEXT;
ALTER TABLE "ContentTranslation" ADD COLUMN "edited" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "ContentTranslation_lang_createdAt_idx" ON "ContentTranslation"("lang", "createdAt");
