const DISC = 'number title body createdAt upvoteCount closed url author{login} category{name} answer{id} labels(first:15){nodes{name}}';
const COMMENT = 'id body createdAt upvoteCount isAnswer author{login} replies(first:50){totalCount nodes{id body createdAt upvoteCount author{login}}}';

export const ONE = `query($o:String!,$r:String!,$n:Int!,$after:String){repository(owner:$o,name:$r){discussion(number:$n){${DISC} comments(first:50,after:$after){totalCount pageInfo{hasNextPage endCursor} nodes{${COMMENT}}}}}}`;
export const MANY = `query($o:String!,$r:String!,$after:String){repository(owner:$o,name:$r){discussions(first:15,after:$after,orderBy:{field:CREATED_AT,direction:DESC}){totalCount pageInfo{hasNextPage endCursor} nodes{${DISC} comments(first:30){totalCount pageInfo{hasNextPage endCursor} nodes{${COMMENT}}}}}}}`;
