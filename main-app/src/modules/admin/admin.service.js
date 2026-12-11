import bcrypt from "bcryptjs";
import prisma from "../../shared/config/db.js";
import usersRepository from "../users/users.repository.js";
import ordersRepository from "../orders/orders.repository.js";
import invitesRepository from "./admin.repository.js";
import selects from "./admin.selects.js";
import AppError from "../../shared/utils/AppError.js";
import { hashToken, createInviteToken } from "../../shared/utils/tokens.js";
import { sendAdminInviteEmail } from "../../shared/queue/emailQueue.js";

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

export { inviteAdmin, acceptInvite, getAllOrders };