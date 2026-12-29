import { bindings, defineConfig } from "cf/config";

/**
 * Secret-like files were detected but not read or migrated: .dev.vars, .env, .env.example. Only `secrets.required` entries are migrated.
 * @see https://developers.cloudflare.com/workers/configuration/secrets/
 */

/**
 * This migration needs manual work. Resolve every TODO in this file, then remove the error below.
 */
/**
 * TODO(@cloudflare): cf migrate: d1_databases.0: The options `migrations_dir` at `d1_databases.0` require manual migration.
 */
// throw new Error("Migration incomplete. Resolve every cf migrate TODO in `cloudflare.config.ts`.");

export default defineConfig({
	worker: {
		name: "garducoffee-pos",
		compatibilityDate: "2026-12-23",
		compatibilityFlags: [
			"nodejs_compat",
		],
		entrypoint: "./worker/index.ts",
		assets: {
			notFoundHandling: "single-page-application",
			runWorkerFirst: [
				"/api/*",
			],
		},
		env: {
			SHOP_ID: bindings.text("garducoffee-demo"),
			DB: bindings.d1({
				name: "garducoffee-pos-db",
				id: "ed53ac8c-6aae-4f90-b195-f912d7efefb4",
			}),
			ASSETS: bindings.assets(),
		},
		/**
		 * TODO(@cloudflare): cf migrate: The options `migrations_dir` at `d1_databases.0` require manual migration.
		 */
	},
});
