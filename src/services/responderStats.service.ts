import { prisma } from "../prisma";

/**
 * The wider picture for the 30-day report: messages per day, per account, the customer list, the links and broadcasts sent.
 * Messages the responder or the owner answered are counted from what was stored; nothing here is estimated.
 */
export async function richStats(userId: string, since: Date) {
  const base = { userId, createdAt: { gte: since } };
  const [incoming, byConnection, contacts, newContacts, optedOut, orderLinks, bookingLinks, broadcasts, byOwner, aiReplies] = await Promise.all([
    prisma.responderInteraction.findMany({ where: { ...base, byOwner: false }, select: { createdAt: true } }),
    prisma.responderInteraction.groupBy({ by: ["connectionId"], where: { ...base, byOwner: false }, _count: { _all: true } }),
    prisma.responderContact.count({ where: { userId } }),
    prisma.responderContact.count({ where: { userId, createdAt: { gte: since } } }),
    prisma.responderContact.count({ where: { userId, optedOut: true } }),
    prisma.responderInteraction.count({ where: { ...base, reason: "order_link" } }),
    prisma.responderInteraction.count({ where: { ...base, reason: "booking_link" } }),
    prisma.responderBroadcast.aggregate({ where: base, _count: { _all: true }, _sum: { sent: true } }),
    prisma.responderInteraction.count({ where: { ...base, byOwner: true, reason: { not: "broadcast" } } }),
    prisma.responderAiCall.count({ where: base }).catch(() => 0),
  ]);
  const perDay = new Map<string, number>();
  for (const row of incoming) {
    const key = row.createdAt.toISOString().slice(0, 10);
    perDay.set(key, (perDay.get(key) ?? 0) + 1);
  }
  const days: { date: string; count: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    const date = new Date(Date.now() - i * 24 * 3600 * 1000).toISOString().slice(0, 10);
    days.push({ date, count: perDay.get(date) ?? 0 });
  }
  const connections = await prisma.channelConnection.findMany({ where: { id: { in: byConnection.map((g) => g.connectionId) }, userId }, select: { id: true, accountName: true, channel: { select: { name: true } } } });
  const peakHour = (() => {
    const hours = new Array(24).fill(0);
    for (const row of incoming) hours[row.createdAt.getUTCHours()]++;
    const max = Math.max(...hours);
    return max ? hours.indexOf(max) : null;
  })();
  return {
    total: incoming.length,
    perDay: days,
    peakHourUtc: peakHour,
    byAccount: byConnection
      .map((g) => { const c = connections.find((x) => x.id === g.connectionId); return { name: c?.accountName || c?.channel.name || "", channel: c?.channel.name ?? "", count: g._count._all }; })
      .sort((a, b) => b.count - a.count),
    customers: { total: contacts, added: newContacts, optedOut },
    links: { orders: orderLinks, booking: bookingLinks },
    broadcasts: { count: broadcasts._count._all, delivered: broadcasts._sum.sent ?? 0 },
    ownerReplies: byOwner,
    aiReplies,
  };
}
