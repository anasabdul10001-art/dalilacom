-- 2026-12-23: what the account had before a shop grant, so revoking the grant puts it back.
ALTER TABLE "ServiceGrant" ADD COLUMN "previousPlanId" TEXT;
ALTER TABLE "ServiceGrant" ADD COLUMN "previousEndsAt" TIMESTAMP(3);

-- The general comment reply in Modern Standard Arabic; only rules still carrying the old default wording change.
ALTER TABLE "ResponderRule" ALTER COLUMN "generalReplyPublic" SET DEFAULT 'أهلاً بك 🌿 أرسلنا لك التفاصيل على الخاص';
ALTER TABLE "ResponderRule" ALTER COLUMN "generalReplyPrivate" SET DEFAULT 'أهلاً {name}، شكراً لتعليقك. التفاصيل والسعر والطلب عند المحل. راسلنا هنا على الصفحة وسنرد عليك بكل التفاصيل.';
UPDATE "ResponderRule" SET "generalReplyPublic" = 'أهلاً بك 🌿 أرسلنا لك التفاصيل على الخاص' WHERE "generalReplyPublic" = 'أهلاً فيك 🌿 بعتنا لك التفاصيل على الخاص';
UPDATE "ResponderRule" SET "generalReplyPrivate" = 'أهلاً {name}، شكراً لتعليقك. التفاصيل والسعر والطلب عند المحل. راسلنا هنا على الصفحة وسنرد عليك بكل التفاصيل.' WHERE "generalReplyPrivate" = 'أهلاً {name}، شكراً لتعليقك. التفاصيل والسعر والطلب عند المحل — راسلنا هون على الصفحة ومنرد عليك بكل التفاصيل.';
