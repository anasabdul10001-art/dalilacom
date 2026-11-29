-- WhatsApp (official Cloud API) as an auto-responder channel. The channel row itself is switched over by the seed.
ALTER TYPE "ChannelDriver" ADD VALUE IF NOT EXISTS 'WHATSAPP';
