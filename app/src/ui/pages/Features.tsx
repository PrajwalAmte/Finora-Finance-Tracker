import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Screen } from '../components/kit';
import { FeatureList } from '../components/FeatureList';
import { featureRoute, features } from '../features';
import { useData } from '../vault';

export default function FeaturesPage() {
  const data = useData();
  const navigate = useNavigate();
  return (
    <Screen title="Everything Finora can do" subtitle="Tap one to go straight to it." back>
      <FeatureList items={features()} onOpen={f => navigate(featureRoute(f, data))} />
    </Screen>
  );
}
