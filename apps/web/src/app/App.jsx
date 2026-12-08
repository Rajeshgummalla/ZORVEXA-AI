import { useEffect } from 'react';
import { Provider, useDispatch, useSelector } from 'react-redux';
import { RouterProvider } from 'react-router-dom';
import { store } from './store.js';
import { router } from './router.jsx';
import { bootstrapSession } from '../features/auth/authSlice.js';
import {
  fetchCurrentSubscription,
  resetSubscriptionState,
} from '../features/billing/subscriptionSlice.js';

function SessionBootstrap({ children }) {
  const dispatch = useDispatch();
  const { user, accessToken } = useSelector((state) => state.auth);

  useEffect(() => {
    dispatch(bootstrapSession());
  }, [dispatch]);

  useEffect(() => {
    if (user && accessToken) {
      dispatch(fetchCurrentSubscription());
    } else {
      dispatch(resetSubscriptionState());
    }
  }, [dispatch, user, accessToken]);

  return children;
}

export function App() {
  return (
    <Provider store={store}>
      <SessionBootstrap>
        <RouterProvider router={router} />
      </SessionBootstrap>
    </Provider>
  );
}

export default App;
