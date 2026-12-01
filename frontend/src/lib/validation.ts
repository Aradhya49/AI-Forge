const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(value: string): string | undefined {
  const email = value.trim();
  if (!email) return "Enter your email address.";
  if (!EMAIL_PATTERN.test(email)) return "Enter a valid email address, for example name@company.com.";
}

export function validateName(value: string): string | undefined {
  if (value.trim().length < 2) return "Enter your full name (at least 2 characters).";
}

export const PASSWORD_MIN_LENGTH = 8;

export function validateNewPassword(value: string): string | undefined {
  if (value.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return "Include at least one letter and one number.";
}

export function validateRequired(value: string, message: string): string | undefined {
  if (!value) return message;
}
