# MAĞARA — Owner Master Brief (verbatim, received 2026-12-08)

> Source of truth for scope. Stored verbatim by the Team Lead (MG-011). Do not edit; record changes as new owner decisions in `docs/product/requirements.md` and `.claude/skills/maghara-project-context/DECISIONS.md`.

## 1. Project Overview

Build MAĞARA, a professional, production-ready e-commerce website specializing in gifts and gift boxes for men.

The existing multi-agent engineering team, skills, hooks, model assignments, communication protocols, and continuous-learning mechanisms are already configured.

This is a new development session. Inspect the existing `CLAUDE.md`, agent definitions, skills, configuration, and available project documentation before starting.

Do not recreate the agent team.

The main session must operate as Team Lead and manage the project using the existing engineering team.

## 2. Brand and Design Requirements

- Brand name: MAĞARA.
- Business: Gifts and gift boxes for men.
- Primary colors: Black and red.
- Visual identity: Masculine, premium, and professional.
- The website must not look AI-generated or like a generic template.

The UI/UX Designer is responsible for researching, designing, and developing the complete visual identity, design system, user experience, typography, layouts, animations, responsive behavior, and customer journeys using the relevant skills.

Do not impose predefined layouts, specific color codes, typography, or design patterns. Allow the UI/UX Designer to make professional design decisions.

The final design must be reviewed visually in a real browser across desktop, tablet, and mobile devices.

## 3. Business and Functional Requirements

Build a fully functional e-commerce website with:

- Homepage.
- Product and gift box catalogs.
- Categories and subcategories.
- Product detail pages.
- Gift box detail pages.
- Guided gift discovery and filtering.
- Custom gift box creation.
- Traditional product search.
- Shopping cart.
- Checkout.
- Online payment integration.
- Delivery management.
- Customer registration and authentication.
- Customer accounts.
- Order history and tracking.
- Discounts and promotions.
- Necessary informational and legal pages.
- Fully functional administration panel.

The initial website language must be Azerbaijani, and the store currency must be AZN.

Use existing approved business requirements, categories, and filter sequences if available in the project documentation.

If these requirements are missing, do not invent permanent business decisions. Make categories, attributes, filter options, and filter ordering configurable through the administration panel.

Record missing business inputs in the project backlog and handoff document.

## 4. Software Architecture

The Software Architect must determine the appropriate technology stack and system architecture based on the business requirements, scalability, security, maintainability, development cost, and deployment requirements.

The Architect must coordinate with the Backend Engineer, Frontend Engineer, Database Administrator, DevOps Engineer, and Security Engineer through the Team Lead.

Avoid unnecessary architectural complexity and overengineering.

After the technology stack is selected, the Skills Engineer must identify and resolve any technology-specific skill gaps before implementation begins.

## 5. Database and Backend

Build a real, persistent database and a fully functional backend.

The Database Administrator must take responsibility for database design, schema creation, relationships, constraints, indexes, migrations, data integrity, backups, and recovery.

The database must support all required e-commerce functionality, including products, categories, filters, gift boxes, inventory, customers, orders, payments, delivery, promotions, permissions, and administrative activity.

The Backend Engineer must implement secure APIs and business logic in coordination with the Database Administrator and Software Architect.

Do not build a frontend-only prototype or rely on hardcoded data.

Development seed data must be clearly identified as demonstration data.

All critical pricing, stock, payment, order, and authorization logic must be validated on the server.

## 6. Administration Panel

Create a complete, secure, and functional administration panel connected to the actual backend and database.

The administrator must be able to manage:

- Products, images, prices, and variants.
- Categories and subcategories.
- Product attributes.
- Gift boxes and packaging.
- Gift discovery filters and their sequence.
- Inventory and stock.
- Customers.
- Orders.
- Payment statuses.
- Delivery statuses.
- Discounts and promotional campaigns.
- Homepage and editable website content.
- Administrative users and permissions.
- Sales and business analytics.

Analytics must be calculated from real database records.

Do not create fake statistics, decorative dashboards, or nonfunctional controls.

Implement appropriate authentication, authorization, role-based access control, and audit logging.

## 7. AI Search and RAG — Deferred Phase

MAĞARA will eventually include an AI-powered gift discovery and search system based on RAG.

However, AI Search and RAG implementation are explicitly outside the scope of the current development phase.

For now:

- Implement traditional database-backed search and filtering.
- Maintain clean and structured product metadata.
- Ensure the architecture allows future AI search integration.
- Avoid architectural decisions that would unnecessarily complicate future RAG implementation.

Do not implement embeddings, vector search, RAG pipelines, LLM integrations, AI recommendations, or AI chat functionality yet.

The AI Engineer should participate only if architectural consultation is necessary.

The RAG phase will begin after the core website, backend, database, admin panel, e-commerce workflows, and testing are complete, and only after my explicit instruction.

## 8. Professional Software Development Lifecycle

Execute this project as a professional software engineering company would deliver a real commercial website.

Follow a structured development lifecycle:

### Phase 1 — Requirements Analysis
- Understand the business objectives.
- Analyze functional and nonfunctional requirements.
- Identify missing business requirements.
- Define project scope and acceptance criteria.
- Establish the product backlog.
- Identify dependencies, constraints, and risks.

### Phase 2 — Architecture and Technical Design
- Select the technology stack.
- Define system architecture.
- Design database architecture.
- Establish API contracts.
- Define security requirements.
- Define testing and deployment strategies.
- Identify required technology-specific skills.

### Phase 3 — UX/UI Design
- Conduct appropriate design research.
- Define customer journeys and user flows.
- Establish information architecture.
- Create the visual identity and design system.
- Design the customer-facing website and administration panel.
- Validate usability and responsiveness.

The UI/UX Designer must lead this phase independently within the approved business and brand requirements.

### Phase 4 — Development Foundation
- Establish the repository structure.
- Configure development environments.
- Initialize the database and migrations.
- Establish backend and frontend foundations.
- Configure Docker, CI/CD, testing, and development tooling.

### Phase 5 — Implementation
- Implement features according to the prioritized backlog.
- Coordinate frontend, backend, and database development.
- Develop the administration panel.
- Implement e-commerce workflows.
- Integrate all application components.

Use an iterative development process with incremental, independently verified milestones.

### Phase 6 — Quality Assurance
- Unit testing.
- Integration testing.
- End-to-end testing.
- Functional testing.
- Regression testing.
- Security testing.
- Accessibility testing.
- Performance testing.
- Responsive and cross-browser testing.
- Independent code review.
- Visual design review.

Testing and review must also occur throughout development, not only during this phase.

### Phase 7 — Production Readiness
- Resolve outstanding defects.
- Validate production configuration.
- Prepare deployment infrastructure.
- Verify database migrations.
- Validate backup and recovery procedures.
- Complete operational and technical documentation.
- Conduct final acceptance testing.

Do not purchase external services or deploy to paid infrastructure without my approval.

## 9. Agent Collaboration

The Team Lead must manage the entire development lifecycle using the existing engineering team.

Every agent must use its assigned skills and operate within its professional responsibilities.

All agent communication, task assignments, dependencies, handoffs, and escalation must pass through the Team Lead.

When an agent completes its task, it must report the result, blockers, and recommended next action to the Team Lead.

The Team Lead must then assign the appropriate next agent.

For example:
- Architect completes technical design → Team Lead assigns implementation tasks.
- UI/UX Designer completes design → Team Lead assigns Frontend Engineer.
- Backend Engineer completes APIs → Team Lead assigns QA Engineer.
- QA Engineer identifies defects → Team Lead assigns the responsible engineer.
- Security Engineer identifies vulnerabilities → Team Lead coordinates remediation.
- QA verifies a resolved bug → Team Lead triggers the skill-learning workflow.

Use genuine independent agent execution. Do not simulate multiple professional roles within one conversation.

Execute independent tasks in parallel where appropriate.

Avoid unnecessary agent invocations and excessive token consumption.

Implementation agents must not approve their own work.

## 10. Continuous Learning

Preserve the existing continuous-learning mechanism.

Every confirmed, resolved, and independently verified bug must be recorded in the relevant project-specific skill.

The recorded knowledge must include the root cause, verified solution, prevention strategy, and regression test where applicable.

The Skills Engineer must maintain and improve project-specific skills throughout development.

Use the existing hooks and task completion mechanisms to enforce this workflow.

Agents must consult relevant skills and historical bug knowledge before performing similar tasks.

## 11. Persistent Project Documentation and Handoff

Create a root-level `HANDOFF.md` immediately when starting the project.

This file must allow a completely new Claude Code session to understand the project and continue work without depending on previous conversation history.

Maintain the file continuously throughout development.

It must contain:
- Project objective and scope.
- Current development phase.
- Selected technology stack.
- Architecture overview.
- Repository structure.
- Completed work.
- Work in progress.
- Pending tasks.
- Known bugs and blockers.
- Important decisions.
- Outstanding business requirements.
- Database and migration status.
- Testing status and verified results.
- Relevant skill updates.
- Recent changes and commits.
- Application startup and testing commands.
- Exact next steps.

Update `HANDOFF.md` after every significant milestone, at safe checkpoints during long tasks, and before ending a session.

Do not wait until the session context is exhausted to update the handoff.

Maintain separate technical documentation for architecture, database design, API contracts, design system, backlog, decision history, testing, and deployment where appropriate.

Update `CLAUDE.md` to require every future session to read `HANDOFF.md` before starting work.

Completed work must not be repeated unnecessarily in future sessions.

## 12. Production and Engineering Standards

The website must be a real commercial application, not a demonstration prototype.

Ensure:
- Maintainable architecture and source code.
- Responsive design.
- Accessibility.
- Secure authentication and authorization.
- Database integrity.
- Secure payment processing.
- Appropriate error handling and logging.
- Automated testing.
- Version-controlled database migrations.
- Environment-based configuration.
- Secure secret management.
- Docker-based deployment.
- CI/CD.
- Backup and recovery.
- SEO.
- Performance optimization.

Use a payment sandbox until actual merchant credentials and payment provider details are supplied.

Do not fabricate successful payments.

Do not commit credentials, secrets, or private customer data.

Use Git and maintain meaningful commits for verified milestones.

## 13. Communication Policy

All communication with me must be in Azerbaijani.

Everything else must be in English, including:
- Agent-to-agent communication.
- Source code.
- Technical documentation.
- Skills.
- Optimized prompts.
- Task descriptions.
- Tests.
- Logs.
- Git commits.

Customer-facing website content must initially be in Azerbaijani.

Provide concise progress updates covering completed work, participating agents, verified results, blockers, and next steps.

Ask for my input when a genuine business decision or approval is required. Allow specialized agents to independently handle ordinary technical and professional decisions.

## Final Instruction

Operate as the Team Lead of a professional software engineering company responsible for delivering MAĞARA.

Use the existing agent team, skills, hooks, and established workflows.

Begin with requirements analysis and proceed through the complete professional software development lifecycle.

Do not stop after producing a project plan.

Delegate, implement, integrate, test, review, and verify the actual website.

Maintain persistent project documentation and HANDOFF.md throughout the entire process.

Deliver a fully functional, production-ready e-commerce website with a real backend, database, and administration panel.

Do not begin the AI Search and RAG phase until I explicitly authorize it.
