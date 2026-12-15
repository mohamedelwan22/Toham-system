import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth';
import districtRoutes from './routes/districts';
import opportunityRoutes from './routes/opportunities';
import offerRoutes from './routes/offers';
import noteRoutes from './routes/notes';
import dashboardRoutes from './routes/dashboard';
import approvalRoutes from './routes/approvals';
import repRoutes from './routes/reps';
import auditRoutes from './routes/audit';
import exportRoutes from './routes/exports';

export const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.use('/api/auth', authRoutes);
app.use('/api/districts', districtRoutes);
app.use('/api/opportunities', opportunityRoutes);
app.use('/api/offers', offerRoutes);
app.use('/api/notes', noteRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/approvals', approvalRoutes);
app.use('/api/reps', repRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/exports', exportRoutes);

app.use((_req, res) => {
  res.status(404).json({ success: false, error: 'not_found' });
});

const port = Number(process.env.PORT ?? 3000);

if (require.main === module) {
  app.listen(port, () => {
    console.log(`API ready on http://localhost:${port}`);
  });
}
