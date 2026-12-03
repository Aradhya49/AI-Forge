# AI-Forge

AI-Forge is an AI-powered Software Development Lifecycle (SDLC) automation platform developed as a final-year B.Tech Computer Science and Engineering capstone project at MIT World Peace University, Pune.

The platform brings different stages of software development into a single workspace. It uses specialised AI agents, Retrieval-Augmented Generation (RAG), machine learning and artifact traceability to assist users throughout the software development process.

## Live Application

- [AI-Forge](https://ai-forge-rose.vercel.app/)
- [GitHub Repository](https://github.com/Aradhya49/AI-Forge)

## Project Overview

Software development involves multiple stages, including requirement analysis, planning, system design, coding, testing and deployment. These activities are often performed using different tools, making it difficult to maintain consistency when requirements change.

AI-Forge aims to address this problem by connecting software development artifacts and providing AI-assisted support across different SDLC stages.

The platform follows a human-in-the-loop approach, where users can review, modify and approve generated artifacts before proceeding to the next stage.

## Key Features

### 1. Project Management and Adaptive SDLC

- User registration and authentication.
- Project creation and management.
- Project dashboard and SDLC workspace.
- Phase-wise progress tracking.
- Workflow dependencies and approval gates.
- Support for seven SDLC methodologies:
  - Agile / Scrum
  - Waterfall
  - Iterative
  - Incremental
  - Spiral
  - V-Model
  - Hybrid / Custom

### 2. AI Agent Studio

AI-Forge includes eight specialised AI agents:

| Agent | Purpose |
|---|---|
| Requirements Analysis | Generates functional and non-functional requirements |
| Planning | Creates tasks, milestones, sprints and effort estimates |
| Architecture | Suggests system architecture, components and API designs |
| Code Generation | Generates starter source code based on approved artifacts |
| Testing | Generates test cases and test scripts |
| Security | Identifies potential security issues and suggests improvements |
| Documentation | Generates technical and project documentation |
| DevOps | Suggests deployment configurations and CI/CD workflows |

The agents use project context and previously approved artifacts to generate relevant outputs.

Generated artifacts can be reviewed, edited, approved and versioned.

### 3. Retrieval-Augmented Generation (RAG)

The knowledge base allows users to upload project-specific documents and provide additional context to AI agents.

- Supports PDF, DOCX, TXT and Markdown files.
- Supports manually added project notes.
- Extracts and divides document content into smaller passages.
- Generates vector embeddings using all-MiniLM-L6-v2.
- Retrieves relevant passages using cosine similarity.
- Provides retrieved context to AI agents during generation.

This helps agents produce responses that are more relevant to project requirements and technical constraints.

### 4. Artifact Traceability

AI-Forge connects related software development artifacts through an interactive graph.

The graph represents relationships between:

- Requirements
- User stories
- Acceptance criteria
- Development tasks
- Architecture components
- API endpoints
- Source code files
- Test cases
- Security findings

Users can explore relationships between artifacts and identify missing traceability links.

### 5. Change Impact Analysis

When a requirement changes, the platform helps identify other artifacts that may be affected.

- Requirement version comparison.
- Detection of added, removed and modified requirements.
- Direct and indirect impact analysis.
- Graph-based dependency traversal.
- Impact severity classification.
- What-if analysis before applying a change.

### 6. Consistency Monitor

The consistency monitor helps identify possible gaps across SDLC artifacts.

- Requirements without linked implementation.
- Requirements without associated test cases.
- Missing artifact relationships.
- Outdated artifacts.
- Missing upstream dependencies.

These findings help users identify areas that require further review.

### 7. Engineering Intelligence

The platform includes a separate Python-based service for software engineering predictions.

| Feature | Approach |
|---|---|
| Effort Estimation | Linear Support Vector Regression |
| Defect Prediction | Random Forest Classifier |
| Project Risk Assessment | Rule-based scoring |

The effort estimation model predicts story points from task descriptions.

The defect prediction model uses software code metrics to estimate potential defect risk.

The risk assessment engine considers factors such as overdue tasks, blocked tasks, security findings, requirement changes and test coverage.

These predictions are intended to support engineering decisions rather than replace human judgement.

### 8. Testing and Security

- AI-generated test cases and test scripts.
- Requirement-to-test traceability.
- Test coverage based on requirement links.
- AI-assisted security analysis.
- Basic static security checks.
- Security findings grouped by severity.

Generated tests are not automatically considered executed, and AI-generated security findings require manual verification.

### 9. Research Evaluation

AI-Forge includes a research evaluation module for comparing different approaches using recorded experiments.

- LLM-only vs RAG-based generation.
- LLM-only vs graph-based change impact analysis.
- Machine learning model evaluation.
- Experiment history.
- JSON and CSV result exports.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js, React.js, TypeScript, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas, Mongoose |
| Authentication | JWT, bcrypt |
| Generative AI | Groq API, GPT-OSS-120B |
| RAG | Hugging Face Transformers.js, all-MiniLM-L6-v2, cosine similarity |
| Machine Learning | Python, Scikit-learn, Pandas, NumPy, Joblib |
| ML API | FastAPI, Uvicorn |
| Graph Visualisation | React Flow |
| Document Processing | pdf-parse, Mammoth |
| Version Control | Git, GitHub |
| Deployment | Vercel, Render, MongoDB Atlas |

## System Architecture

```mermaid
flowchart TD
    U[User] --> F[Next.js Frontend]
    F --> B[Node.js and Express Backend]

    B --> DB[(MongoDB Atlas)]
    B --> A[AI Agent Orchestrator]
    B --> R[RAG Knowledge Base]
    B --> T[Traceability and Impact Analysis]
    B --> M[FastAPI ML Service]

    A --> L[Groq LLM API]
    R --> E[Embedding Model]
    R --> DB
    R --> A
    T --> DB

    M --> E1[Effort Estimation]
    M --> E2[Defect Prediction]
    M --> E3[Risk Assessment]
```

## Research Contribution

Existing software development tools provide useful features for project management, coding assistance, documentation and automation.

AI-Forge explores the integration of these activities through:

- Methodology-aware SDLC workflows.
- Specialised AI agents using shared project context.
- Project-specific knowledge retrieval using RAG.
- Versioned artifacts with human approval.
- Graph-based traceability and change impact analysis.
- Consistency monitoring across SDLC stages.
- Software engineering predictions and experimental evaluation.

The main focus is not just generating code, but maintaining relationships and consistency between different software development artifacts.

## Datasets and Machine Learning

### Effort Estimation

- Dataset: Deep-SE story point estimation dataset.
- Original dataset size: 23,313 issue records.
- Input: Task title and description.
- Text representation: TF-IDF.
- Model: Linear Support Vector Regression.
- Evaluation: Project-disjoint train, validation and test splits.

### Defect Prediction

- Dataset: NASA JM1 software defect dataset.
- Original dataset size: 13,204 records.
- Records after cleaning: 8,732.
- Input: 21 software code metrics.
- Model: Random Forest Classifier.
- Evaluation: Stratified train, validation and test splits.

### Dataset References

- [Deep-SE Dataset](https://github.com/vtawosi/Deep-SE)
- [NASA Software Defect Datasets](https://github.com/klainfo/NASADefectDataset)

## Project Structure

```text
AI-Forge/
├── frontend/
│   ├── src/
│   ├── public/
│   └── package.json
│
├── backend/
│   ├── src/
│   ├── scripts/
│   ├── tests/
│   └── package.json
│
├── ml-service/
│   ├── models/
│   ├── reports/
│   ├── training/
│   ├── main.py
│   ├── test_api.py
│   └── requirements.txt
│
└── README.md
```

## Local Setup

### Prerequisites

- Node.js 22
- Python 3.13
- npm
- MongoDB Atlas account or compatible MongoDB instance
- Groq API key
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/Aradhya49/AI-Forge.git
cd AI-Forge
```

### 2. Backend Setup

```bash
cd backend
npm ci
```

Create a `.env` file inside the backend directory using `.env.example` as a reference.

```env
NODE_ENV=development
PORT=5000
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=your_secure_jwt_secret
JWT_EXPIRES_IN=1d
FRONTEND_URL=http://localhost:3000

LLM_PROVIDER=groq
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
GROQ_REASONING_EFFORT=low

ML_SERVICE_URL=http://127.0.0.1:8001
```

The JWT secret must contain at least 32 characters.

Start the backend:

```bash
npm run dev
```

Backend URL: http://localhost:5000/api

### 3. Frontend Setup

Open a new terminal from the project root.

```bash
cd frontend
npm ci
```

Create a `.env.local` file inside the frontend directory.

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api
NEXT_PUBLIC_REQUIRE_AUTH=true
```

Start the frontend:

```bash
npm run dev
```

Frontend URL: http://localhost:3000

### 4. Machine Learning Service Setup

Open another terminal from the project root.

```bash
cd ml-service
python -m venv .venv
```

Activate the virtual environment.

Windows:

```bash
.venv\Scripts\activate
```

Windows Git Bash:

```bash
source .venv/Scripts/activate
```

Linux / macOS:

```bash
source .venv/bin/activate
```

Install dependencies and start the service.

```bash
pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8001
```

ML Service URL: http://127.0.0.1:8001

The repository includes trained model files and evaluation reports, so model retraining is not required for running the existing ML service.

Keep all three services running while using the application locally.

## Deployment

AI-Forge is deployed using the following services:

| Component | Platform |
|---|---|
| Frontend | Vercel |
| Backend API | Render |
| Machine Learning Service | Render |
| Database | MongoDB Atlas |

Live application: https://ai-forge-rose.vercel.app/

The backend and ML service use free hosting instances, so the first request after a period of inactivity may take longer.

## Current Limitations

- AI-generated artifacts require human review and validation.
- Generated source code is not automatically executed or deployed.
- Generated test cases are not automatically executed.
- Graph-based impact analysis depends on the quality of artifact relationships.
- Requirement comparison may be affected by changes in artifact identifiers.
- Machine learning predictions may not generalise to all software projects.
- Research experiments currently use a limited number of evaluation cases.
- Automated CI/CD execution and a dedicated release readiness module require further development.
- Free hosting instances may introduce cold-start delays and resource limitations.
