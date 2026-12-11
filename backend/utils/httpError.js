export class HttpError extends Error {
  constructor(status, message, options) {
    super(message, options);
    this.status = status;
  }
}

export function apiError(error, _request, response, next) {
  if (response.headersSent) return next(error);
  if (error.code === 11000) {
    const fields = { email: 'Email address', studentId: 'Student ID', staffId: 'Staff ID',
      normalizedName: 'Category name', locationCode: 'Location code', normalizedKey: 'Building, floor and room combination' };
    const field = Object.keys(error.keyPattern || {})[0];
    return response.status(409).json({ success: false, message: `${fields[field] || 'Value'} is already in use.` });
  }
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ success: false, message: 'Invalid JSON request.' });
  }
  if (error instanceof URIError) {
    return response.status(400).json({ success: false, message: 'The address contains an invalid code.' });
  }
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ success: false, message: 'Request is too large.' });
  }
  if (error.name === 'ValidationError') {
    return response.status(400).json({ success: false, message: 'Invalid account information.' });
  }
  if (error instanceof HttpError) {
    return response.status(error.status).json({ success: false, message: error.message });
  }
  console.error('CampusFix API request failed.', error.name);
  response.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
}
