export interface User {
  id: number;
  username: string;
  role: string;
}

export interface Category {
  id: number;
  name: string;
  sortOrder: number;
  count: number;
}

export interface Entry {
  id: number;
  categoryId: number | null;
  categoryName: string | null;
  title: string;
  url: string;
  description: string;
  icon: string;
  tags: string[];
  sortOrder: number;
  hasSecret: boolean;
  account?: string;
  password?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EntryPayload {
  title: string;
  url: string;
  categoryId?: number | null;
  account?: string;
  password?: string;
  description?: string;
  icon?: string;
  tags?: string | string[];
}
