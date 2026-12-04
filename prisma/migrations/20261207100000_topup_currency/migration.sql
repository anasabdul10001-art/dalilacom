-- The currency the person paid a top-up in (ISO code), so the team sees it and the dollar amount can be worked out.
ALTER TABLE "TopUpRequest" ADD COLUMN "currency" TEXT;
