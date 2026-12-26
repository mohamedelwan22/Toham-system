// لازم أول import: بيحمّل .env من روت الريبو قبل أي ملف يقرا منه.
import './lib/env';
// لازم قبل أي Router عشان يلف كل الـhandlers.
import './lib/asyncErrors';
import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth';
import districtRoutes from './routes/districts';
import opportunityRoutes from './routes/opportunities';
import offerRoutes from './routes/offers';
import customerRoutes from './routes/customers';
import noteRoutes from './routes/notes';
import dashboardRoutes from './routes/dashboard';
import approvalRoutes from './routes/approvals';
import repRoutes from './routes/reps';
import auditRoutes from './routes/audit';
import exportRoutes from './routes/exports';
import leadRoutes from './routes/leads';
import paymentRoutes from './routes/payments';
import commissionRoutes from './routes/commissions';
import custodyRoutes from './routes/custody';
import searchRoutes from './routes/search';
import { errorHandler, notFoundHandler } from './middleware/error';
import { installProcessErrorHandlers } from './lib/processErrors';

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
app.use('/api/customers', customerRoutes);
app.use('/api/notes', noteRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/approvals', approvalRoutes);
app.use('/api/reps', repRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/exports', exportRoutes);
app.use('/api/leads', leadRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/commissions', commissionRoutes);
app.use('/api/custody', custodyRoutes);
app.use('/api/search', searchRoutes);

app.use(notFoundHandler);

// آخر ميدلوير في السلسلة: أي خطأ من أي مسار بيخرج JSON بدل ما يقتل العملية.
app.use(errorHandler);

const port = Number(process.env.PORT ?? 3000);

if (require.main === module) {
  installProcessErrorHandlers();
  app.listen(port, () => {
    console.log(`API ready on http://localhost:${port}`);
  });
}
