-- Owner 2026-12-22: the general comment reply. A comment on a rule's posts that matches no keyword
-- gets a short public answer and one private message (once per person per post, emoji-only and
-- thank-you comments excluded, counted in the plan's private-reply quota). On by default,
-- including for rules that already exist; the owner can switch it off per rule.
ALTER TABLE "ResponderRule" ADD COLUMN "generalReplyEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "ResponderRule" ADD COLUMN "generalReplyPublic" TEXT NOT NULL DEFAULT 'أهلاً فيك 🌿 بعتنا لك التفاصيل على الخاص';
ALTER TABLE "ResponderRule" ADD COLUMN "generalReplyPrivate" TEXT NOT NULL DEFAULT 'أهلاً {name}، شكراً لتعليقك. التفاصيل والسعر والطلب عند المحل — راسلنا هون على الصفحة ومنرد عليك بكل التفاصيل.';

-- Who wrote it, by platform id, so the general private reply goes once per person per post.
ALTER TABLE "ResponderInteraction" ADD COLUMN "authorRef" TEXT;
