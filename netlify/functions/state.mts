import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

type Lead = {
  id: string;
  businessName: string;
  contactName: string;
  phone: string;
  email: string;
  status: string;
  assignedTo: string;
  followUpAt: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

type Payment = {
  id: string;
  clientName: string;
  phone: string;
  amount: number;
  currency: string;
  frequency: string;
  status: string;
  assignedTo: string;
  nextDueDate: string;
  lastPaidAt: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

type State = { leads: Lead[]; payments: Payment[] };

function emptyState(): State {
  return { leads: [], payments: [] };
}

function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

const COLLECTIONS = ["leads", "payments"] as const;

export default async (req: Request, context: Context) => {
  const store = getStore({ name: "nexus-tracker", consistency: "strong" });

  if (req.method === "GET") {
    const state = ((await store.get("state", { type: "json" })) as State | null) || emptyState();
    return Response.json(state);
  }

  if (req.method === "POST") {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return new Response("Invalid JSON body", { status: 400 });
    }

    const { collection, op, id, data } = body || {};
    if (!COLLECTIONS.includes(collection)) {
      return new Response('collection must be "leads" or "payments"', { status: 400 });
    }
    if (op !== "create" && op !== "update" && op !== "delete") {
      return new Response("op must be create, update or delete", { status: 400 });
    }

    const state = ((await store.get("state", { type: "json" })) as State | null) || emptyState();
    const list = state[collection as "leads" | "payments"] as any[];
    const now = new Date().toISOString();

    if (op === "create") {
      const item = { ...data, id: newId(), createdAt: now, updatedAt: now };
      list.push(item);
    } else if (op === "update") {
      if (!id) return new Response("id required for update", { status: 400 });
      const idx = list.findIndex((x) => x.id === id);
      if (idx === -1) return new Response("not found", { status: 404 });
      list[idx] = { ...list[idx], ...data, id, updatedAt: now };
    } else if (op === "delete") {
      if (!id) return new Response("id required for delete", { status: 400 });
      state[collection as "leads" | "payments"] = list.filter((x) => x.id !== id) as any;
    }

    await store.setJSON("state", state);
    return Response.json(state);
  }

  return new Response("Method not allowed", { status: 405 });
};

export const config: Config = {
  path: "/api/state",
};
