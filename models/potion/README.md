# Potion base 2M

Kritado bundles the English static sentence embedding model from [MinishLab](https://huggingface.co/minishlab/potion-base-2M/tree/389b9f64be5aa4ae7a6bc6fe95ef20ce485ae5da). The weights are the original safetensors file. The vocabulary is the token list from that revision’s tokenizer.json, ordered by numeric ID. The distribution includes the project’s MIT license.

The build checks the weights and packages a lazy-loaded local JavaScript module for the two WebViews. Related tasks are ranked by cosine similarity of mean-pooled token vectors. Inference uses task titles and a query entered by the user.
