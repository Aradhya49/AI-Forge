export type UserRole = "admin" | "project_manager" | "developer" | "tester" | "viewer";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string; // ISO 8601
  updatedAt?: string;
}

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export interface LoginInput {
  email: string;
  password: string;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}
