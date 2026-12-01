const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const dashboardService = require("../services/dashboard.service");

const get = asyncHandler(async (req, res) => {
  sendSuccess(res, await dashboardService.getDashboard(req.user));
});

module.exports = { get };
