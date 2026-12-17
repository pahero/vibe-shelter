declare global {
  namespace Express {
    interface User {
      id: string;
      email: string;
      fullName: string | null;
      role: "OWNER" | "ADMIN" | "STAFF" | "VIEWER";
      isTest: boolean;
      passwordChangeRequired: boolean;
      status?: "ACTIVE" | "INACTIVE";
    }
  }
}

export {};
