-- The shop's own social media pages and website ({"instagram":"https://…"}); only the ones it filled in are kept.
ALTER TABLE "MerchantProfile" ADD COLUMN "socialLinks" JSONB;
