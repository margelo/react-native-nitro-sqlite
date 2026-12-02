import {
  NavigationContainer,
  createStackNavigator,
  useNavigation,
  type StackNavigationProp,
} from 'nitro-ui-navigation'
import { Text, View } from 'nitro-ui-renderer'
import { UnitTestScreen } from './screens/UnitTestScreen'
import { BenchmarkScreen } from './screens/BenchmarkScreen'
import { SqlConsoleScreen } from './screens/SqlConsoleScreen'
import { MigrationTestScreen } from './screens/MigrationTestScreen'
import { Page, colors } from './ui'
import { useTapGesture } from './useTapGesture'

type Routes = {
  Home: undefined
  UnitTests: undefined
  Benchmarks: undefined
  SqlConsole: undefined
  Migration: undefined
}
const Stack = createStackNavigator<Routes>()

/** Uses native stack navigation, including Android back and iOS swipe-back. */
export function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Home">
        <Stack.Screen
          name="Home"
          component={HomeScreen}
          options={{ title: 'NitroUI SQLite Example' }}
        />
        <Stack.Screen
          name="UnitTests"
          component={UnitTestScreen}
          options={{ title: 'Unit Tests' }}
        />
        <Stack.Screen
          name="Benchmarks"
          component={BenchmarkScreen}
          options={{ title: 'Benchmarks' }}
        />
        <Stack.Screen
          name="SqlConsole"
          component={SqlConsoleScreen}
          options={{ title: 'SQL Console' }}
        />
        <Stack.Screen
          name="Migration"
          component={MigrationTestScreen}
          options={{ title: 'Database Migration' }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  )
}

function HomeScreen() {
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  return (
    <View
      layout={{ flex: 1 }}
      style={{ background: colors.background }}
    >
      <Page
        gap={0}
        contentLayout={{ alignItems: 'center' }}
      >
        <HomeLink
          title="Unit Tests"
          onPress={() => navigation.navigate('UnitTests')}
        />
        <HomeLink
          title="Benchmarks"
          onPress={() => navigation.navigate('Benchmarks')}
        />
        <HomeLink
          title="SQL Console"
          onPress={() => navigation.navigate('SqlConsole')}
        />
        <HomeLink
          title="Database Migration"
          onPress={() => navigation.navigate('Migration')}
        />
      </Page>
    </View>
  )
}

function HomeLink({ title, onPress }: { title: string; onPress: () => void }) {
  const gestures = useTapGesture(onPress)
  return (
    <View
      gestureRecognizers={gestures}
      layout={{ paddingBottom: 10 }}
    >
      <Text
        fontSize={18}
        color="black"
      >
        {title}
      </Text>
    </View>
  )
}
