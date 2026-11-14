import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Tabs } from 'expo-router';

import { colors, tabBarStyle } from '@/theme';

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle,
        tabBarLabelStyle: { fontSize: 13, fontWeight: '600' },
        headerStyle: { backgroundColor: colors.panel },
        headerTintColor: colors.text,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Drive',
          headerShown: false,
          tabBarIcon: ({ color }) => <MaterialCommunityIcons size={26} name="navigation-variant" color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="vehicle"
        options={{
          title: 'Vehicle',
          tabBarIcon: ({ color }) => <MaterialCommunityIcons size={26} name="truck" color={color as string} />,
        }}
      />
      <Tabs.Screen
        name="fatigue"
        options={{
          title: 'Fatigue',
          tabBarIcon: ({ color }) => <MaterialCommunityIcons size={26} name="sleep" color={color as string} />,
        }}
      />
    </Tabs>
  );
}
