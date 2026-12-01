const asyncHandler = require("../utils/asyncHandler");
const { sendSuccess } = require("../utils/response");
const { toUserDTO } = require("../utils/serializers");
const { validateRegister, validateLogin, validateForgotPassword } = require("../utils/validators");
const authService = require("../services/auth.service");

const register = asyncHandler(async (req, res) => {
  const result = await authService.register(validateRegister(req.body));
  sendSuccess(res, result, 201);
});

const login = asyncHandler(async (req, res) => {
  const result = await authService.login(validateLogin(req.body));
  sendSuccess(res, result);
});

const me = asyncHandler(async (req, res) => {
  sendSuccess(res, toUserDTO(req.user));
});

// Email delivery is not configured in Phase 2A, so this must not claim that an email was sent.
// The response is identical whether or not the account exists (no account enumeration).
const FORGOT_PASSWORD_MESSAGE =
  "If an account exists, a password reset request has been recorded. " +
  "Email delivery is not configured on this server yet, so no email was sent.";

const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = validateForgotPassword(req.body);
  await authService.createPasswordResetToken(email);
  sendSuccess(res, { message: FORGOT_PASSWORD_MESSAGE });
});

module.exports = { register, login, me, forgotPassword };
