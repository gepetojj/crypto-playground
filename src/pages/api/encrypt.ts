import type { APIRoute } from "astro";

import { encrypt } from "@cosmixclub/crypto";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
	try {
		const { config, data } = (await request.json()) as {
			config: any;
			data: string;
		};

		if (!config?.privacyKey || !config?.privacySalt) {
			return new Response(JSON.stringify({ error: "privacyKey and privacySalt are required" }), {
				status: 400,
				headers: { "Content-Type": "application/json" },
			});
		}

		if (typeof data !== "string" || !data.length) {
			return new Response(JSON.stringify({ error: "data must be a non-empty string" }), {
				status: 400,
				headers: { "Content-Type": "application/json" },
			});
		}

		const result = encrypt(config).fromString(data);
		return new Response(JSON.stringify({ ok: true, result }), {
			status: 200,
			headers: { "Content-Type": "application/json" },
		});
	} catch (err: any) {
		console.error(err);
		return new Response(JSON.stringify({ error: String(err?.message || err) }), {
			status: 500,
			headers: { "Content-Type": "application/json" },
		});
	}
};
