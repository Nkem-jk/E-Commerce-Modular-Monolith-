module.exports = {
  idOnly: { id: true },

  // accepting an invite: which email and role the invite is for
  inviteInfo: { id: true, email: true, roleName: true },

  // after accepting
  newAdmin: { id: true, name: true, email: true, roleName: true, createdAt: true },

  // admin order list: who bought, how much, whether it was paid
  adminOrder: {
    id: true,
    status: true,
    total: true,
    createdAt: true,
    user: { select: { id: true, name: true, email: true } },
    payment: { select: { status: true, reference: true } },
    items: { select: { productId: true, quantity: true, price: true } },
  },
};