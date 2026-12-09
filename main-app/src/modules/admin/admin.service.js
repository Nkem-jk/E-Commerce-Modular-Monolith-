const bcrypt = require("bcryptjs");
const prisma = require("../../shared/config/db");
const usersRepository = require("../users/users.repository");
const ordersRepository = require("../orders/orders.repository");
const invitesRepository = require("./admin.repository");
const selects = require("./admin.selects");
const AppError = require("../../shared/utils/AppError");
const { hashToken, createInviteToken } = require("../../shared/utils/tokens");
const { sendAdminInviteEmail } = require("../../shared/queue/emailQueue");

const SALT_ROUNDS = 12;

async function inviteAdmin(invitedById, { email }) {
  const existingAccount = await usersRepository.findOne({
    where: { email },
    select: selects.idOnly,
  });

  if (existingAccount) {
    throw new AppError("This email already has an account", 409);
  }

  const { rawToken, hashedToken, expiresAt } = createInviteToken();

  // Inviting the same email again replaces the old invite, so the old link stops working
  await invitesRepository.deleteMany({ where: { email } });

  await invitesRepository.create({
    data: { email, tokenHash: hashedToken, expiresAt, invitedById },
    select: selects.idOnly,
  });

  const inviteUrl = `${process.env.CLIENT_URL}/accept-invite?token=${rawToken}`;

  await sendAdminInviteEmail(email, inviteUrl);
}

async function acceptInvite({ token, name, password }) {
  const invite = await invitesRepository.findOne({
    where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() } },
    select: selects.inviteInfo,
  });

  if (!invite) throw new AppError("Invite link is invalid or has expired", 400);

  const existingAccount = await usersRepository.findOne({
    where: { email: invite.email },
    select: selects.idOnly,
  });

  if (existingAccount) {
    throw new AppError("This email already has an account", 409);
  }

  const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);

  // The account is created and the invite is used up together, so the link works once
  return prisma.$transaction(async (tx) => {
    const admin = await usersRepository.create(
      {
        data: {
          name,
          email: invite.email,
          password: hashedPassword,
          roleName: invite.roleName,
        },
        select: selects.newAdmin,
      },
      tx,
    );

    await invitesRepository.delete(
      { where: { id: invite.id }, select: selects.idOnly },
      tx,
    );

    return admin;
  });
}

function getAllOrders({ status } = {}) {
  return ordersRepository.findMany({
    where: status ? { status } : undefined,
    select: selects.adminOrder,
    orderBy: { createdAt: "desc" },
  });
}

module.exports = { inviteAdmin, acceptInvite, getAllOrders };