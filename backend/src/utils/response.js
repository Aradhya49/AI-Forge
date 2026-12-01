/** Success envelope: { success: true, data } */
function sendSuccess(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

/** Failure envelope: { success: false, error: { code, message, details? } } */
function sendFailure(res, status, code, message, details) {
  const error = { code, message };
  if (details && Object.keys(details).length > 0) error.details = details;
  return res.status(status).json({ success: false, error });
}

module.exports = { sendSuccess, sendFailure };
