import React from 'react';
import { useParams } from 'react-router-dom';
import { PlanWeekScreen } from '../components/dashboard/PlanWeekScreen';

const PlanWeekPage = () => {
  const { repId } = useParams();

  return <PlanWeekScreen districts={[]} repId={repId} />;
};

export default PlanWeekPage;