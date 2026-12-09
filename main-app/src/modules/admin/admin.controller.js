const adminService = require("./admin.service");

async function inviteAdmin(req, res) {
  await adminService.inviteAdmin(req.user.id, req.body);

  res.status(201).json({ success: true, message: "Invite sent" });
}

async function acceptInvite(req, res) {
  const admin = await adminService.acceptInvite(req.body);

  res
    .status(201)
    .json({ success: true, message: "Admin account created, you can log in", data: admin });
}

async function getAllOrders(req, res) {
  const orders = await adminService.getAllOrders(req.query);

  res.status(200).json({ success: true, message: "Orders retrieved", data: orders });
}

module.exports = { inviteAdmin, acceptInvite, getAllOrders };