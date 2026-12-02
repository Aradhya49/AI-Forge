# Phase 3B + Phase 4 integration
Phase 3B is the base. Phase 4 new files and eight shared-file changes were integrated; package scripts and dependencies were combined, and both agent panels retained. Specialized agent prompts now consume retrieved knowledge and execution outputs retain retrieval traces. Existing UP_TO_DATE checks do not track knowledge-base changes; use Regenerate anyway after changing knowledge. Retrieved passages are prompt context, not proof of factual reliance.

Validation: all backend JavaScript files passed node --check. Dependency installation could not complete in the offline environment (Transformers.js not cached). No merged runtime, TypeScript build, real embeddings, MongoDB or Groq tests were run. Existing project docs describe Phase 3B; see this file for integration status.

Windows: preserve local .env and frontend .env.local, run npm install in backend and frontend, then npm run rag:warmup in backend, npm test, and start both servers. Use existing credentials and GROQ_MODEL=openai/gpt-oss-120b. Do not commit secrets or model caches. Test in a separate folder first.
